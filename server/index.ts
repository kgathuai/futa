import fs from 'node:fs'
import path from 'node:path'
import 'dotenv/config'
import express from 'express'
import cors from 'cors'
import mongoose from 'mongoose'
import { connectDatabase, store, type AccountRecord, type TeamPayload } from './store.ts'
import { buildLink, isEmailConfigured, sendEmail } from './email.ts'
import { initiateStkPush, isMpesaConfigured } from './mpesa.ts'
import { isIndividualSport } from '../src/lib/sports.ts'

const app = express()
const port = Number(process.env.PORT ?? 4000)
const mongoUri = process.env.MONGODB_URI ?? 'mongodb://127.0.0.1:27017/futa_monolith'
// Email verification is paused until a working mail sender is configured.
const emailVerificationEnabled = process.env.EMAIL_VERIFICATION_ENABLED !== 'false'
const allowedRoles = new Set(['tm', 'coach', 'captain', 'admin', 'superadmin'])
// Profiles can be created/edited by team management; players, fans, and referees cannot.
const teamEditors = new Set(['tm', 'coach', 'captain', 'admin', 'superadmin'])
// Roles a visitor may self-register with. Never includes admin/superadmin.
const publicRoles = new Set(['tm', 'coach', 'captain', 'player', 'referee', 'fan'])
// Roles a superadmin may assign from the app. superadmin itself is CLI-only.
const assignableRoles = new Set([...publicRoles, 'admin'])
const roleLabels: Record<string, string> = {
  tm: 'TM',
  coach: 'Coach',
  captain: 'captain',
  player: 'player',
  referee: 'Referee',
  fan: 'Fan',
  fun: 'Fan', // legacy alias for pre-rename accounts
  admin: 'admin',
}
const normalizeRole = (role: string) => {
  const normalized = role.trim().toLowerCase()
  return normalized === 'fun' ? 'fan' : normalized
}
const isAdminRole = (role: string) => {
  const normalized = normalizeRole(role)
  return normalized === 'admin' || normalized === 'superadmin'
}
const isSuperAdminRole = (role: string) => normalizeRole(role) === 'superadmin'
const canManageTeam = (user: RequestUser, teamName: string) => {
  if (isAdminRole(user.role)) {
    return true
  }
  return Boolean(user.team) && user.team.trim().toLowerCase() === teamName.trim().toLowerCase()
}

// Manager tools (members, invites) should use the same club as the team
// profile: the club the account owns, or its current registered team. Heal a
// drifted account.team field at the same time.
const resolveManagedTeamName = async (user: RequestUser) => {
  const candidate = user.team?.trim() ?? ''
  const profile = await store.getTeam(user.id, candidate)
  const resolved = profile?.name?.trim() ?? ''
  if (!resolved) {
    return candidate
  }
  if (candidate.toLowerCase() !== resolved.toLowerCase()) {
    await store
      .updateAccountProfile(
        user.id,
        resolved,
        String(profile?.county ?? ''),
        String(profile?.homeGround ?? ''),
      )
      .catch(() => null)
  }
  return resolved
}
const corsOrigins = (process.env.CORS_ORIGIN ?? '')
  .split(',')
  .map((origin) => origin.trim())
  .filter(Boolean)

app.use(cors(corsOrigins.length > 0 ? { origin: corsOrigins } : {}))
app.use(express.json({ limit: '10mb', inflate: false }))
app.use((req, res, next) => globalLimiter(req, res, next))

// Fail fast and clearly while the database is unreachable (e.g. Atlas IP allow-list).
app.use('/api', (req, res, next) => {
  if (req.path === '/health' || mongoose.connection.readyState === 1) {
    next()
    return
  }

  res.status(503).json({
    error: 'Database unavailable. Add this server’s IP to the MongoDB Atlas allow-list, then retry.',
    db: mongoose.connection.readyState === 2 ? 'connecting' : 'unavailable',
  })
})

interface RequestUser {
  id: string
  name: string
  role: string
  team: string
  email: string
  phone?: string
}

interface MatchWithInteractions {
  likedByAccountIds?: string[]
  ratedByAccountIds?: string[]
  comments?: unknown
  [key: string]: unknown
}

interface PublicCommentReply {
  id: string
  text: string
  authorName: string
  likes: number
  likedByMe: boolean
  createdAt: string
}

interface PublicComment {
  id: string
  text: string
  authorName: string
  likes: number
  likedByMe: boolean
  createdAt: string
  replies: PublicCommentReply[]
}

const normalizePublicComments = (comments: unknown, viewerAccountId?: string): PublicComment[] => {
  if (!Array.isArray(comments)) {
    return []
  }

  return comments
    .map((entry, index) => {
      if (typeof entry === 'string') {
        const text = entry.trim()
        if (!text || text === 'Match announced.') {
          return null
        }

        const splitIndex = text.indexOf(':')
        const authorName = splitIndex > 0 ? text.slice(0, splitIndex).trim() : 'Unknown'
        const body = splitIndex > 0 ? text.slice(splitIndex + 1).trim() : text

        return {
          id: `legacy-${index + 1}`,
          text: body,
          authorName: authorName || 'Unknown',
          likes: 0,
          likedByMe: false,
          createdAt: new Date(0).toISOString(),
          replies: [],
        } satisfies PublicComment
      }

      if (!entry || typeof entry !== 'object') {
        return null
      }

      const raw = entry as {
        id?: unknown
        text?: unknown
        authorName?: unknown
        likes?: unknown
        likedByAccountIds?: unknown
        createdAt?: unknown
        replies?: unknown
      }

      const text = typeof raw.text === 'string' ? raw.text.trim() : ''
      if (!text) {
        return null
      }

      const likedByAccountIds = Array.isArray(raw.likedByAccountIds)
        ? raw.likedByAccountIds.filter((v): v is string => typeof v === 'string' && v.trim().length > 0)
        : []

      const replies = Array.isArray(raw.replies)
        ? raw.replies
            .map((reply, replyIndex) => {
              if (!reply || typeof reply !== 'object') {
                return null
              }

              const rawReply = reply as {
                id?: unknown
                text?: unknown
                authorName?: unknown
                likes?: unknown
                likedByAccountIds?: unknown
                createdAt?: unknown
              }

              const replyText = typeof rawReply.text === 'string' ? rawReply.text.trim() : ''
              if (!replyText) {
                return null
              }

              const replyLikedBy = Array.isArray(rawReply.likedByAccountIds)
                ? rawReply.likedByAccountIds.filter((v): v is string => typeof v === 'string' && v.trim().length > 0)
                : []

              return {
                id: typeof rawReply.id === 'string' && rawReply.id.trim() ? rawReply.id : `reply-${index + 1}-${replyIndex + 1}`,
                text: replyText,
                authorName:
                  typeof rawReply.authorName === 'string' && rawReply.authorName.trim()
                    ? rawReply.authorName.trim()
                    : 'Unknown',
                likes: Number.isFinite(rawReply.likes as number) ? Math.max(0, Number(rawReply.likes)) : 0,
                likedByMe: Boolean(viewerAccountId && replyLikedBy.includes(viewerAccountId)),
                createdAt:
                  typeof rawReply.createdAt === 'string' && rawReply.createdAt.trim()
                    ? rawReply.createdAt
                    : new Date(0).toISOString(),
              } satisfies PublicCommentReply
            })
            .filter((reply): reply is PublicCommentReply => reply !== null)
        : []

      return {
        id: typeof raw.id === 'string' && raw.id.trim() ? raw.id : `comment-${index + 1}`,
        text,
        authorName: typeof raw.authorName === 'string' && raw.authorName.trim() ? raw.authorName.trim() : 'Unknown',
        likes: Number.isFinite(raw.likes as number) ? Math.max(0, Number(raw.likes)) : 0,
        likedByMe: Boolean(viewerAccountId && likedByAccountIds.includes(viewerAccountId)),
        createdAt: typeof raw.createdAt === 'string' && raw.createdAt.trim() ? raw.createdAt : new Date(0).toISOString(),
        replies,
      } satisfies PublicComment
    })
    .filter((comment): comment is PublicComment => comment !== null)
}

const sanitizeAccount = (account: AccountRecord) => ({
  id: account.id,
  name: account.name,
  team: account.team,
  county: account.county,
  homeGround: account.homeGround,
  role: account.role,
  sport: account.sport,
  sports: account.sports ?? [],
  email: account.email ?? '',
  phone: account.phone ?? '',
  avatar: account.avatar ?? '',
  emailVerified: account.emailVerified !== false,
})

const isMatchPlayed = (match: {
  status?: string
  kickoff?: string
  durationMinutes?: number
  homeScore?: number
  awayScore?: number
}) => {
  // Unconfirmed or declined invitations never count as played.
  if (match.status === 'pending' || match.status === 'declined') {
    return false
  }
  if (match.homeScore !== undefined && match.awayScore !== undefined) {
    return true
  }
  const kickoff = match.kickoff ? new Date(match.kickoff).getTime() : Number.NaN
  if (!Number.isFinite(kickoff)) {
    return false
  }
  return Date.now() >= kickoff + (match.durationMinutes ?? 90) * 60_000
}

const sanitizeMatchForViewer = (match: MatchWithInteractions, viewerAccountId?: string) => {
  const likedBy = Array.isArray(match.likedByAccountIds) ? match.likedByAccountIds : []
  const ratedBy = Array.isArray(match.ratedByAccountIds) ? match.ratedByAccountIds : []
  const comments = normalizePublicComments(match.comments, viewerAccountId)
  const {
    likedByAccountIds: _likedByAccountIds,
    ratedByAccountIds: _ratedByAccountIds,
    scoreReminderSentAt: _scoreReminderSentAt,
    ...rest
  } = match

  return {
    ...rest,
    comments,
    likedByMe: viewerAccountId ? likedBy.includes(viewerAccountId) : false,
    ratedByMe: viewerAccountId ? ratedBy.includes(viewerAccountId) : false,
  }
}

const getBearerToken = (value: string | undefined) => {
  if (!value) {
    return null
  }
  if (!value.startsWith('Bearer ')) {
    return null
  }
  return value.slice(7).trim()
}

const getRequestUser = async (authorizationHeader: string | undefined): Promise<RequestUser | null> => {
  const token = getBearerToken(authorizationHeader)
  if (!token) {
    return null
  }

  const session = await store.getSession(token)
  if (!session) {
    return null
  }

  const account = await store.findAccountById(session.accountId)
  if (!account) {
    return null
  }

  return {
    id: account.id,
    name: account.name,
    role: account.role,
    team: account.team,
    email: account.email ?? '',
    phone: account.phone ?? '',
  }
}

const KENYAN_MOBILE = /^(?:\+?254|0)?([17]\d{8})$/
const normalizeKenyanPhone = (value: string): string | null => {
  const match = value.replace(/[\s()-]/g, '').match(KENYAN_MOBILE)
  return match ? `254${match[1]}` : null
}
const findRefereeByName = async (name: string) => {
  const wanted = name.trim().toLowerCase()
  if (!wanted) {
    return null
  }
  const referees = await store.getReferees()
  return referees.find((referee) => referee.name.trim().toLowerCase() === wanted) ?? null
}

const isEmailAddress = (value: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim())

// Very small in-memory limiter for the API surface (per IP + bucket).
const rateBuckets = new Map<string, { count: number; resetAt: number }>()
const rateLimit = (bucket: string, max: number, windowMs: number) => {
  return (req: express.Request, res: express.Response, next: express.NextFunction) => {
    const key = `${bucket}:${req.ip ?? 'unknown'}`
    const now = Date.now()
    const entry = rateBuckets.get(key)

    if (!entry || entry.resetAt <= now) {
      rateBuckets.set(key, { count: 1, resetAt: now + windowMs })
      next()
      return
    }

    if (entry.count >= max) {
      res.status(429).json({ error: 'Too many attempts. Please try again in a few minutes.' })
      return
    }

    entry.count += 1
    next()
  }
}

const globalLimiter = rateLimit('api', 600, 60_000)

const sendVerificationEmail = async (account: { id: string; name: string; email?: string }) => {
  if (!account.email?.trim()) {
    return { delivered: false }
  }
  const issued = await store.createAuthToken(account.id, 'verify', 60 * 24)
  if (!issued) {
    return { delivered: false }
  }

  const link = buildLink('/verify-email', issued.token)
  return sendEmail({
    to: account.email,
    subject: 'Verify your email for Kambumbu',
    text: `Hi ${account.name || 'there'},

Confirm your email address to finish setting up your Kambumbu account:
${link}

This link works for 24 hours. If it expires, open the login screen and tap
"Resend verification" to get a fresh one.

If you did not create this account you can ignore this message.`,
    html: `<div style="font-family:system-ui,-apple-system,'Segoe UI',sans-serif;line-height:1.6;color:#10203a">
  <p>Hi ${(account.name || 'there').replace(/[<>&]/g, '')},</p>
  <p>Confirm your email address to finish setting up your Kambumbu account.</p>
  <p style="margin:24px 0">
    <a href="${link}" style="background:#2ed598;color:#07111f;padding:12px 20px;border-radius:10px;font-weight:700;text-decoration:none">Verify my email</a>
  </p>
  <p style="font-size:13px;color:#5b6b86">Or paste this link into your browser:<br /><a href="${link}">${link}</a></p>
  <p style="font-size:13px;color:#5b6b86">The link works for 24 hours. If it expires, use “Resend verification” on the login screen.</p>
</div>`,
  })
}

app.get('/api/config', (_req, res) => {
  res.json({
    emailVerification: emailVerificationEnabled,
    emailDeliveryConfigured: isEmailConfigured(),
  })
})

app.get('/api/health', (_req, res) => {
  const readyState = mongoose.connection.readyState
  const db = readyState === 1 ? 'connected' : readyState === 2 ? 'connecting' : 'unavailable'
  res.status(db === 'connected' ? 200 : 503).json({ status: db === 'connected' ? 'ok' : 'degraded', mode: 'monolith', db })
})

app.get('/api/matches', async (req, res) => {
  const viewer = await getRequestUser(req.header('authorization'))
  const matches = await store.getMatches()
  res.json(matches.map((match) => sanitizeMatchForViewer(match as MatchWithInteractions, viewer?.id)))
})

app.get('/api/matches/my', async (req, res) => {
  const user = await getRequestUser(req.header('authorization'))
  if (!user) {
    res.status(401).json({ error: 'Unauthorized.' })
    return
  }

  const teamName = user.team?.trim()
  if (!teamName) {
    res.status(400).json({ error: 'Your account has no team set.' })
    return
  }

  const matches = await store.getMatchesForTeam(teamName)
  res.json(matches.map((match) => sanitizeMatchForViewer(match as MatchWithInteractions, user.id)))
})

app.post('/api/matches', async (req, res) => {
  const user = await getRequestUser(req.header('authorization'))
  if (!user) {
    res.status(401).json({ error: 'Unauthorized.' })
    return
  }

  if (!allowedRoles.has(user.role.trim().toLowerCase())) {
    res.status(403).json({ error: 'Only TM, Coach, captain, or an admin can create matches.' })
    return
  }

  const teamName = user.team?.trim()
  if (!teamName) {
    res.status(400).json({ error: 'Your account has no team set.' })
    return
  }

  const body = req.body as {
    awayTeam?: string
    venue?: string
    kickoff?: string
    durationMinutes?: number
    raceTo?: number
    sets?: number
    category?: 'League' | 'Friendly' | 'Cup'
    sport?: string
    comment?: string
    referee?: string
    intraSquad?: boolean
    homeTeam?: string
  }

  if (!body.awayTeam || !body.venue || !body.kickoff || (!body.durationMinutes && !body.raceTo) || !body.category || !body.sport) {
    res.status(400).json({ error: 'Missing match fields.' })
    return
  }

  // Pool sports are a race to a number of racks, not a timed game.
  const raceTo = Number(body.raceTo)
  if (body.raceTo !== undefined && (!Number.isInteger(raceTo) || raceTo < 1 || raceTo > 15 || raceTo % 2 === 0)) {
    res.status(400).json({ error: 'Pick an odd race-to target: 1, 3, 5 … 15 racks.' })
    return
  }

  const sets = Number(body.sets)
  if (body.sets !== undefined && (!Number.isInteger(sets) || sets < 1 || sets > 7 || sets % 2 === 0)) {
    res.status(400).json({ error: 'Pick an odd number of sets: 1, 3, 5 or 7.' })
    return
  }

  const intraSquad = Boolean(body.intraSquad)
  let awayTeam = body.awayTeam?.trim() ?? ''
  let homeTeam = teamName

  if (intraSquad) {
    // Sisi kwa sisi: the same club fields two sides (Team A vs Team B).
    homeTeam = body.homeTeam?.trim() || `${teamName} A`
    awayTeam = `${teamName} B`
  } else {
    if (!awayTeam) {
      res.status(400).json({ error: 'Choose the opposing team.' })
      return
    }
    if (awayTeam === teamName) {
      res.status(400).json({ error: 'Home and away teams must be different.' })
      return
    }

    const registeredTeamNames = await store.getRegisteredTeamNames()
    if (!registeredTeamNames.includes(awayTeam)) {
      res.status(400).json({
        error: `"${awayTeam}" is not a registered team. Register the team before adding it to a match.`,
      })
      return
    }
  }

  if (!Number.isFinite(new Date(body.kickoff).getTime()) || new Date(body.kickoff).getTime() <= Date.now()) {
    res.status(400).json({ error: 'Pick a kickoff time in the future.' })
    return
  }

  // Friendlies follow the same rule as requests: a team can only be booked once.
  if (body.category === 'Friendly') {
    const bookingConflict = await store.findBookingConflict({
      teamNames: [homeTeam, awayTeam],
      kickoffIso: body.kickoff,
    })
    if (bookingConflict) {
      res.status(409).json({ error: `That time is unavailable — ${bookingConflict}` })
      return
    }
  }

  if (body.referee?.trim()) {
    const registered = await findRefereeByName(body.referee)
    if (!registered) {
      res.status(400).json({ error: 'That referee is not registered on Kambumbu. Pick a registered referee.' })
      return
    }
  }

  const clash = await store.findVenueClash(body.venue, body.kickoff)
  if (clash) {
    res.status(409).json({
      error: `${body.venue} already hosts ${clash.homeTeam} vs ${clash.awayTeam} around that time. Pick another slot or venue.`,
      clash,
    })
    return
  }

  if (!body.referee?.trim()) {
    const referees = await store.getReferees()
    for (const referee of referees) {
      await store.createNotifications([referee.id], {
        type: 'friendly-request',
        title: 'Referee wanted',
        message: `${homeTeam} vs ${awayTeam} on ${new Date(body.kickoff).toLocaleString()} at ${body.venue} needs a referee.`,
        relatedMatchId: '',
      })
    }
  }

  const created = await store.addMatch({
    homeTeam,
    awayTeam,
    venue: body.venue,
    kickoff: body.kickoff,
    durationMinutes: body.durationMinutes || 90,
    raceTo: body.raceTo !== undefined ? raceTo : undefined,
    sets: body.sets !== undefined ? sets : undefined,
    category: body.category,
    sport: body.sport,
    comment: body.comment,
    createdByTeam: teamName,
    createdByAccountId: user.id,
    referee: body.referee,
    intraSquad,
  })

  // Tell the opposing club's management that a fixture has been planned.
  if (!intraSquad) {
    const opponentManagers = (await store.getTeamManagementAccountIds(awayTeam)).filter(
      (accountId) => accountId !== user.id,
    )
    if (opponentManagers.length > 0) {
      await store.createNotifications(opponentManagers, {
        type: 'match-created',
        title: `Match invitation: ${homeTeam} vs ${awayTeam}`,
        message: `${user.name || teamName} invited ${awayTeam} to play ${homeTeam} on ${new Date(body.kickoff).toLocaleString()} at ${body.venue}. Accept or decline it from your notifications.`,
        relatedMatchId: created.id,
      })
    }
  }

  res.status(201).json(sanitizeMatchForViewer(created as MatchWithInteractions, user.id))
})

app.post('/api/matches/:matchId/respond', async (req, res) => {
  const user = await getRequestUser(req.header('authorization'))
  if (!user) {
    res.status(401).json({ error: 'Unauthorized.' })
    return
  }

  const matchId = String(req.params.matchId ?? '').trim()
  const decision = (req.body as { decision?: string }).decision === 'decline' ? 'decline' : 'accept'
  if (!matchId) {
    res.status(400).json({ error: 'Missing match id.' })
    return
  }

  const match = await store.getMatchById(matchId)
  if (!match) {
    res.status(404).json({ error: 'Match not found.' })
    return
  }

  const invitedTeam = String((match as { awayTeam?: string }).awayTeam ?? '').trim()
  const teamName = user.team?.trim() ?? ''
  if (!teamName || invitedTeam.toLowerCase() !== teamName.toLowerCase()) {
    res.status(403).json({ error: 'Only the invited team can answer this invitation.' })
    return
  }
  if (!teamEditors.has(normalizeRole(user.role))) {
    res.status(403).json({ error: 'Only a captain, TM or coach can answer this invitation.' })
    return
  }
  if ((match as { status?: string }).status !== 'pending') {
    res.status(409).json({ error: 'This invitation has already been answered.' })
    return
  }

  const updated = await store.updateMatchStatus(matchId, decision === 'accept' ? 'scheduled' : 'declined')
  if (!updated) {
    res.status(400).json({ error: 'Could not update the invitation.' })
    return
  }

  const homeTeam = String((match as { homeTeam?: string }).homeTeam ?? '')
  const creatorAccountId = String((match as { createdByAccountId?: string }).createdByAccountId ?? '')
  if (creatorAccountId && creatorAccountId !== user.id) {
    await store.createNotifications([creatorAccountId], {
      type: decision === 'accept' ? 'match-accepted' : 'match-declined',
      title: decision === 'accept' ? `Fixture accepted: ${homeTeam} vs ${invitedTeam}` : `Fixture declined: ${homeTeam} vs ${invitedTeam}`,
      message:
        decision === 'accept'
          ? `${invitedTeam} accepted your match invitation for ${new Date((match as { kickoff?: string }).kickoff ?? '').toLocaleString()}.`
          : `${invitedTeam} declined your match invitation. Pick another opponent or date.`,
      relatedMatchId: matchId,
    })
  }

  res.json(sanitizeMatchForViewer(updated as MatchWithInteractions, user.id))
})

app.patch('/api/matches/:matchId/kickoff', async (req, res) => {
  const user = await getRequestUser(req.header('authorization'))
  if (!user) {
    res.status(401).json({ error: 'Unauthorized.' })
    return
  }

  const teamName = user.team?.trim()
  if (!teamName) {
    res.status(400).json({ error: 'Your account has no team set.' })
    return
  }

  const matchId = req.params.matchId?.trim()
  const kickoff = (req.body as { kickoff?: string }).kickoff?.trim()
  if (!matchId || !kickoff) {
    res.status(400).json({ error: 'Match id and kickoff are required.' })
    return
  }

  const existing = await store.getMatchById(matchId)
  if (!existing) {
    res.status(404).json({ error: 'Match not found.' })
    return
  }
  if (
    isMatchPlayed(existing as { status?: string; kickoff?: string; durationMinutes?: number; homeScore?: number; awayScore?: number }) &&
    String((existing as { createdByAccountId?: string }).createdByAccountId ?? '') !== user.id
  ) {
    res.status(409).json({ error: 'This match has already been played — only the person who created it can still reschedule it.' })
    return
  }

  const updated = await store.updateMatchKickoff(matchId, teamName, kickoff)
  if (!updated) {
    res.status(404).json({ error: 'Match not found.' })
    return
  }

  res.json(sanitizeMatchForViewer(updated as MatchWithInteractions, user.id))
})

app.post('/api/matches/:matchId/reschedule', async (req, res) => {
  const user = await getRequestUser(req.header('authorization'))
  if (!user) {
    res.status(401).json({ error: 'Unauthorized.' })
    return
  }

  const teamName = user.team?.trim() ?? ''
  const matchId = String(req.params.matchId ?? '')
  const body = req.body as { newKickoff?: string; reason?: string }
  const newKickoff = body.newKickoff?.trim() ?? ''

  if (!newKickoff || !Number.isFinite(new Date(newKickoff).getTime())) {
    res.status(400).json({ error: 'Provide the new date and time.' })
    return
  }

  if (new Date(newKickoff).getTime() <= Date.now()) {
    res.status(400).json({ error: 'The new kickoff must be in the future.' })
    return
  }

  const match = await store.getMatchForParticipant(matchId, teamName)
  if (!match) {
    res.status(404).json({ error: 'Match not found for your team.' })
    return
  }

  const pending = await store.getPendingReschedule(matchId)
  if (pending) {
    res.status(409).json({ error: 'There is already a pending reschedule request for this match.' })
    return
  }

  const request = await store.createRescheduleRequest({
    matchId,
    requestedBy: teamName,
    requestedByAccountId: user.id,
    currentKickoff: match.kickoff,
    newKickoff,
    reason: body.reason,
  })

  res.status(201).json(request)
})

app.get('/api/matches/:matchId/reschedule', async (req, res) => {
  const pending = await store.getPendingReschedule(String(req.params.matchId ?? ''))
  res.json({ request: pending ?? null })
})

app.post('/api/reschedules/:requestId/respond', async (req, res) => {
  const user = await getRequestUser(req.header('authorization'))
  if (!user) {
    res.status(401).json({ error: 'Unauthorized.' })
    return
  }

  const accept = Boolean((req.body as { accept?: boolean }).accept)
  const request = await store.respondToReschedule(String(req.params.requestId ?? ''), accept)
  if (!request) {
    res.status(404).json({ error: 'That reschedule request is no longer pending.' })
    return
  }

  res.json({ request })
})

app.post('/api/matches/:matchId/events', async (req, res) => {
  const user = await getRequestUser(req.header('authorization'))
  if (!user) {
    res.status(401).json({ error: 'Unauthorized.' })
    return
  }

  if (!allowedRoles.has(user.role.trim().toLowerCase())) {
    res.status(403).json({ error: 'Only TM, Coach, captain, or an admin can log match events.' })
    return
  }

  const teamName = user.team?.trim()
  const matchId = String(req.params.matchId ?? '')
  if (!teamName) {
    res.status(400).json({ error: 'Your account has no team set.' })
    return
  }

  const body = req.body as {
    type?: string
    player?: string
    assist?: string
    minute?: number
    note?: string
  }
  const type = body.type?.trim().toLowerCase()
  const player = body.player?.trim() ?? ''

  if (!['goal', 'yellow', 'red', 'sub'].includes(type ?? '') || !player) {
    res.status(400).json({ error: 'Provide an event type (goal, yellow, red, sub) and a player.' })
    return
  }

  const match = await store.getMatchForParticipant(matchId, teamName)
  if (!match) {
    res.status(404).json({ error: 'Match not found for your team.' })
    return
  }

  const updated = await store.addMatchEvent(matchId, teamName, {
    type: type as 'goal' | 'yellow' | 'red' | 'sub',
    player,
    assist: body.assist,
    minute: Number.isFinite(body.minute) ? Number(body.minute) : undefined,
    note: body.note,
  })

  if (!updated) {
    res.status(404).json({ error: 'Match not found.' })
    return
  }

  res.status(201).json(sanitizeMatchForViewer(updated as MatchWithInteractions, user.id))
})

app.delete('/api/matches/:matchId/events/:eventId', async (req, res) => {
  const user = await getRequestUser(req.header('authorization'))
  if (!user) {
    res.status(401).json({ error: 'Unauthorized.' })
    return
  }

  const teamName = user.team?.trim() ?? ''
  if (!teamName) {
    res.status(400).json({ error: 'Your account has no team set.' })
    return
  }

  const updated = await store.deleteMatchEvent(
    String(req.params.matchId ?? ''),
    teamName,
    String(req.params.eventId ?? ''),
  )
  if (!updated) {
    res.status(404).json({ error: 'Match or event not found.' })
    return
  }

  res.json(sanitizeMatchForViewer(updated as MatchWithInteractions, user.id))
})

// Edit a fixture (even after confirmation). The creator, either team's management
// or an admin may edit; the other side is notified of the change.
// Team sheet: TM/Coach/captain set a 7-a-side or 11-a-side lineup plus subs
// for their own team before kickoff. One lineup per team per match.
app.put('/api/matches/:matchId/lineup', async (req, res) => {
  const user = await getRequestUser(req.header('authorization'))
  if (!user) {
    res.status(401).json({ error: 'Unauthorized.' })
    return
  }
  if (!teamEditors.has(normalizeRole(user.role))) {
    res.status(403).json({ error: 'Only TM, Coach, captain, or an admin can set a lineup.' })
    return
  }

  const body = req.body as {
    team?: string
    format?: number
    starters?: Array<{ id?: string; name?: string; number?: number; position?: string }>
    substitutes?: Array<{ id?: string; name?: string; number?: number; position?: string }>
  }
  const team = body.team?.trim() || user.team
  if (!team || !canManageTeam(user, team)) {
    res.status(403).json({ error: 'You can only set the lineup for your own team.' })
    return
  }

  const format = Number(body.format)
  if (format !== 7 && format !== 11) {
    res.status(400).json({ error: 'Choose 7-a-side or 11-a-side.' })
    return
  }

  const match = await store.getMatchById(req.params.matchId ?? '')
  if (!match) {
    res.status(404).json({ error: 'Match not found.' })
    return
  }

  const teamInMatch = [match.homeTeam, match.awayTeam].some((name: string) => {
    const trimmed = String(name).trim().toLowerCase()
    const wanted = team.toLowerCase()
    return trimmed === wanted || (match.intraSquad && trimmed.startsWith(`${wanted} `))
  })
  if (!teamInMatch) {
    res.status(403).json({ error: 'Your team is not playing in this match.' })
    return
  }

  if (new Date(match.kickoff).getTime() <= Date.now()) {
    res.status(409).json({ error: 'Lineups lock when the match kicks off.' })
    return
  }

  const normalizeLineupPlayers = (
    entries: Array<{ id?: string; name?: string; number?: number; position?: string }> | undefined,
  ) => {
    const players: Array<{ id?: string; name: string; number?: number; position?: string }> = []
    const seen = new Set<string>()
    for (const entry of entries ?? []) {
      const name = entry.name?.trim() ?? ''
      if (!name) {
        continue
      }
      const key = name.toLowerCase()
      if (seen.has(key)) {
        continue
      }
      seen.add(key)
      players.push({
        id: entry.id?.trim() || undefined,
        name,
        number: Number.isFinite(Number(entry.number)) && entry.number !== undefined ? Number(entry.number) : undefined,
        position: entry.position?.trim() || undefined,
      })
    }
    return players
  }

  const starters = normalizeLineupPlayers(body.starters)
  const substitutes = normalizeLineupPlayers(body.substitutes)
  if (starters.length !== format) {
    res.status(400).json({ error: `Choose exactly ${format} starters for ${format}-a-side.` })
    return
  }
  if (substitutes.length > 15) {
    res.status(400).json({ error: 'Too many substitutes.' })
    return
  }
  const starterNames = new Set(starters.map((player) => player.name.toLowerCase()))
  if (substitutes.some((player) => starterNames.has(player.name.toLowerCase()))) {
    res.status(400).json({ error: 'A player cannot be both a starter and a substitute.' })
    return
  }

  const updated = await store.setMatchLineup(req.params.matchId ?? '', {
    team,
    format,
    starters,
    substitutes,
    updatedBy: user.id,
  })
  if (!updated) {
    res.status(404).json({ error: 'Match not found.' })
    return
  }

  res.json(sanitizeMatchForViewer(updated as MatchWithInteractions, user.id))
})

app.patch('/api/matches/:matchId', async (req, res) => {
  const user = await getRequestUser(req.header('authorization'))
  if (!user) {
    res.status(401).json({ error: 'Unauthorized.' })
    return
  }

  const matchId = String(req.params.matchId ?? '')
  const match = await store.getMatchById(matchId)
  if (!match) {
    res.status(404).json({ error: 'Match not found.' })
    return
  }

  const role = normalizeRole(user.role)
  const team = user.team?.trim() ?? ''
  const isAdmin = isAdminRole(user.role)
  const isCreator =
    Boolean((match as { createdByAccountId?: string }).createdByAccountId) &&
    (match as { createdByAccountId?: string }).createdByAccountId === user.id
  const isParticipant = Boolean(team) && [match.homeTeam, match.awayTeam].includes(team)

  if (!isAdmin && !isCreator && !(isParticipant && allowedRoles.has(role))) {
    res.status(403).json({ error: 'Only the creator, the teams involved or an admin can edit this match.' })
    return
  }

  if (
    isMatchPlayed(match as { status?: string; kickoff?: string; durationMinutes?: number; homeScore?: number; awayScore?: number }) &&
    !isCreator
  ) {
    res.status(409).json({ error: 'This match has already been played — only the person who created it can still edit it.' })
    return
  }

  const body = req.body as {
    kickoff?: string
    venue?: string
    durationMinutes?: number
    raceTo?: number
    sets?: number
    referee?: string
    status?: string
  }

  const requestedKickoff = body.kickoff ? new Date(body.kickoff).getTime() : Number.NaN
  const existingKickoff = new Date(String((match as { kickoff?: string }).kickoff ?? '')).getTime()
  // The editor round-trips through a minute-precision input, so treat a
  // sub-minute difference as "the kickoff wasn't changed".
  const kickoffUnchanged =
    Number.isFinite(requestedKickoff) &&
    Number.isFinite(existingKickoff) &&
    Math.abs(requestedKickoff - existingKickoff) < 60_000
  if (body.kickoff && new Date(body.kickoff).getTime() <= Date.now() && !(isCreator && kickoffUnchanged)) {
    res.status(400).json({ error: 'Pick a kickoff time in the future.' })
    return
  }

  if (body.raceTo !== undefined) {
    const raceTo = Number(body.raceTo)
    if (!Number.isInteger(raceTo) || raceTo < 1 || raceTo > 15 || raceTo % 2 === 0) {
      res.status(400).json({ error: 'Pick an odd race-to target: 1, 3, 5 … 15 racks.' })
      return
    }
    body.raceTo = raceTo
  }

  if (body.sets !== undefined) {
    const sets = Number(body.sets)
    if (!Number.isInteger(sets) || sets < 1 || sets > 7 || sets % 2 === 0) {
      res.status(400).json({ error: 'Pick an odd number of sets: 1, 3, 5 or 7.' })
      return
    }
    body.sets = sets
  }

  const updated = await store.updateMatchDetails(matchId, body)
  if (!updated) {
    res.status(400).json({ error: 'Nothing to update.' })
    return
  }

  // Let the other team know what changed.
  const otherTeam =
    match.homeTeam === team || match.intraSquad ? match.awayTeam : match.homeTeam
  const otherManagers = (await store.getTeamManagementAccountIds(otherTeam)).filter(
    (accountId) => accountId !== user.id,
  )
  if (otherManagers.length > 0) {
    const changes = [
      body.kickoff ? `kickoff ${new Date(body.kickoff).toLocaleString()}` : '',
      body.venue ? `venue ${body.venue}` : '',
      body.durationMinutes ? `duration ${body.durationMinutes} min` : '',
      body.raceTo ? `race to ${body.raceTo} racks` : '',
      body.sets ? `${body.sets} sets` : '',
      body.status ? `status ${body.status}` : '',
    ]
      .filter(Boolean)
      .join(', ')

    await store.createNotifications(otherManagers, {
      type: 'match-updated',
      title: 'Match details updated',
      message: `${user.name || team} updated ${match.homeTeam} vs ${match.awayTeam}${changes ? `: ${changes}` : ''}.`,
      relatedMatchId: matchId,
    })
  }

  await store.logAudit({
    actorId: user.id,
    actorName: user.name,
    action: 'match.update',
    targetType: 'match',
    targetId: matchId,
    detail: [match.homeTeam, match.awayTeam].join(' vs '),
  })

  res.json(sanitizeMatchForViewer(updated as MatchWithInteractions, user.id))
})

app.patch('/api/matches/:matchId/score', async (req, res) => {
  const user = await getRequestUser(req.header('authorization'))
  if (!user) {
    res.status(401).json({ error: 'Unauthorized.' })
    return
  }

  if (!allowedRoles.has(user.role.trim().toLowerCase())) {
    res.status(403).json({ error: 'Only TM, Coach, captain, or an admin can update scores.' })
    return
  }

  const teamName = user.team?.trim()
  if (!teamName) {
    res.status(400).json({ error: 'Your account has no team set.' })
    return
  }

  const matchId = req.params.matchId?.trim()
  const body = req.body as {
    homeScore?: number
    awayScore?: number
    goals?: Array<{ team?: string; scorer?: string; assist?: string }>
  }
  if (!matchId || body.homeScore === undefined || body.awayScore === undefined) {
    res.status(400).json({ error: 'Match id, homeScore and awayScore are required.' })
    return
  }

  // Either participating team may report the score.
  const existingMatch = await store.getMatchForParticipant(matchId, teamName)
  if (!existingMatch) {
    res.status(404).json({ error: 'Match not found.' })
    return
  }
  if ((existingMatch as { status?: string }).status === 'pending') {
    res.status(409).json({ error: 'The invited team must accept this fixture before a score can be recorded.' })
    return
  }
  if ((existingMatch as { status?: string }).status === 'declined') {
    res.status(409).json({ error: 'This invitation was declined — no score can be recorded.' })
    return
  }

  const kickoffTime = new Date(existingMatch.kickoff)
  if (Number.isFinite(kickoffTime.getTime()) && kickoffTime.getTime() > Date.now()) {
    res.status(409).json({ error: 'Scores can only be updated when the match has started or after it has ended.' })
    return
  }

  const goals = Array.isArray(body.goals)
    ? body.goals
        .map((goal) => ({
          team: typeof goal.team === 'string' ? goal.team.trim() : '',
          scorer: typeof goal.scorer === 'string' ? goal.scorer.trim() : '',
          assist: typeof goal.assist === 'string' ? goal.assist.trim() : '',
        }))
        .filter(
          (goal) =>
            goal.scorer &&
            (goal.team === existingMatch.homeTeam || goal.team === existingMatch.awayTeam),
        )
        .map((goal) => ({ team: goal.team, scorer: goal.scorer, assist: goal.assist || undefined }))
    : []

  const updated = await store.updateMatchScore(
    matchId,
    teamName,
    body.homeScore,
    body.awayScore,
    goals,
  )
  if (!updated) {
    res.status(404).json({ error: 'Match not found.' })
    return
  }

  res.json(sanitizeMatchForViewer(updated as MatchWithInteractions, user.id))
})

app.post('/api/matches/:matchId/like', async (req, res) => {
  const user = await getRequestUser(req.header('authorization'))
  if (!user) {
    res.status(401).json({ error: 'Unauthorized.' })
    return
  }

  const matchId = req.params.matchId?.trim()
  if (!matchId) {
    res.status(400).json({ error: 'Match id is required.' })
    return
  }

  const result = await store.likeMatch(matchId, user.id)
  if (result.status === 'not-found') {
    res.status(404).json({ error: 'Match not found.' })
    return
  }

  if (result.status === 'already-liked') {
    const current = await store.getMatchById(matchId)
    if (!current) {
      res.status(404).json({ error: 'Match not found.' })
      return
    }

    res.json(sanitizeMatchForViewer(current as MatchWithInteractions, user.id))
    return
  }

  res.json(sanitizeMatchForViewer(result.match as MatchWithInteractions, user.id))
})

app.delete('/api/matches/:matchId/like', async (req, res) => {
  const user = await getRequestUser(req.header('authorization'))
  if (!user) {
    res.status(401).json({ error: 'Unauthorized.' })
    return
  }

  const matchId = req.params.matchId?.trim()
  if (!matchId) {
    res.status(400).json({ error: 'Match id is required.' })
    return
  }

  const result = await store.unlikeMatch(matchId, user.id)
  if (result.status === 'not-found') {
    res.status(404).json({ error: 'Match not found.' })
    return
  }

  if (result.status === 'not-liked') {
    const current = await store.getMatchById(matchId)
    if (!current) {
      res.status(404).json({ error: 'Match not found.' })
      return
    }

    res.json(sanitizeMatchForViewer(current as MatchWithInteractions, user.id))
    return
  }

  res.json(sanitizeMatchForViewer(result.match as MatchWithInteractions, user.id))
})

app.post('/api/matches/:matchId/comment', async (req, res) => {
  const user = await getRequestUser(req.header('authorization'))
  if (!user) {
    res.status(401).json({ error: 'Unauthorized.' })
    return
  }

  const matchId = req.params.matchId?.trim()
  const comment = (req.body as { comment?: string }).comment?.trim()

  if (!matchId || !comment) {
    res.status(400).json({ error: 'Match id and comment are required.' })
    return
  }

  const updated = await store.commentOnMatch(matchId, comment, user.name, user.id)
  if (!updated) {
    res.status(404).json({ error: 'Match not found.' })
    return
  }

  res.json(sanitizeMatchForViewer(updated as MatchWithInteractions, user.id))
})

app.post('/api/matches/:matchId/comments/:commentId/like', async (req, res) => {
  const user = await getRequestUser(req.header('authorization'))
  if (!user) {
    res.status(401).json({ error: 'Unauthorized.' })
    return
  }

  const matchId = req.params.matchId?.trim()
  const commentId = req.params.commentId?.trim()
  if (!matchId || !commentId) {
    res.status(400).json({ error: 'Match id and comment id are required.' })
    return
  }

  const result = await store.likeCommentOnMatch(matchId, commentId, user.id)
  if (result.status === 'not-found') {
    res.status(404).json({ error: 'Match not found.' })
    return
  }

  if (result.status === 'comment-not-found') {
    res.status(404).json({ error: 'Comment not found.' })
    return
  }

  if (result.status === 'already-liked') {
    const current = await store.getMatchById(matchId)
    if (!current) {
      res.status(404).json({ error: 'Match not found.' })
      return
    }

    res.json(sanitizeMatchForViewer(current as MatchWithInteractions, user.id))
    return
  }

  res.json(sanitizeMatchForViewer(result.match as MatchWithInteractions, user.id))
})

app.delete('/api/matches/:matchId/comments/:commentId/like', async (req, res) => {
  const user = await getRequestUser(req.header('authorization'))
  if (!user) {
    res.status(401).json({ error: 'Unauthorized.' })
    return
  }

  const matchId = req.params.matchId?.trim()
  const commentId = req.params.commentId?.trim()
  if (!matchId || !commentId) {
    res.status(400).json({ error: 'Match id and comment id are required.' })
    return
  }

  const result = await store.unlikeCommentOnMatch(matchId, commentId, user.id)
  if (result.status === 'not-found') {
    res.status(404).json({ error: 'Match not found.' })
    return
  }

  if (result.status === 'comment-not-found') {
    res.status(404).json({ error: 'Comment not found.' })
    return
  }

  if (result.status === 'not-liked') {
    const current = await store.getMatchById(matchId)
    if (!current) {
      res.status(404).json({ error: 'Match not found.' })
      return
    }

    res.json(sanitizeMatchForViewer(current as MatchWithInteractions, user.id))
    return
  }

  res.json(sanitizeMatchForViewer(result.match as MatchWithInteractions, user.id))
})

app.post('/api/matches/:matchId/comments/:commentId/reply', async (req, res) => {
  const user = await getRequestUser(req.header('authorization'))
  if (!user) {
    res.status(401).json({ error: 'Unauthorized.' })
    return
  }

  const matchId = req.params.matchId?.trim()
  const commentId = req.params.commentId?.trim()
  const comment = (req.body as { comment?: string }).comment?.trim()

  if (!matchId || !commentId || !comment) {
    res.status(400).json({ error: 'Match id, comment id and reply text are required.' })
    return
  }

  const result = await store.replyToMatchComment(matchId, commentId, comment, user.name, user.id)
  if (result.status === 'not-found') {
    res.status(404).json({ error: 'Match not found.' })
    return
  }

  if (result.status === 'comment-not-found') {
    res.status(404).json({ error: 'Comment not found.' })
    return
  }

  res.json(sanitizeMatchForViewer(result.match as MatchWithInteractions, user.id))
})

app.post('/api/matches/:matchId/rate', async (req, res) => {
  const user = await getRequestUser(req.header('authorization'))
  if (!user) {
    res.status(401).json({ error: 'Unauthorized.' })
    return
  }

  const matchId = req.params.matchId?.trim()
  const rating = Number((req.body as { rating?: number }).rating)

  if (!matchId || !Number.isFinite(rating) || rating < 1 || rating > 5) {
    res.status(400).json({ error: 'Match id and rating between 1 and 5 are required.' })
    return
  }

  const result = await store.rateMatch(matchId, rating, user.id)
  if (result.status === 'not-found') {
    res.status(404).json({ error: 'Match not found.' })
    return
  }

  if (result.status === 'already-rated') {
    res.status(409).json({ error: 'You can only rate a match once.' })
    return
  }

  res.json(sanitizeMatchForViewer(result.match as MatchWithInteractions, user.id))
})

app.delete('/api/matches/:matchId', async (req, res) => {
  const user = await getRequestUser(req.header('authorization'))
  if (!user) {
    res.status(401).json({ error: 'Unauthorized.' })
    return
  }

  const matchId = req.params.matchId?.trim()
  if (!matchId) {
    res.status(400).json({ error: 'Match id is required.' })
    return
  }

  // Admins and superadmins may remove any match; everyone else only their own.
  if (isAdminRole(user.role)) {
    const deleted = await store.deleteMatch(matchId)
    if (!deleted) {
      res.status(404).json({ error: 'Match not found.' })
      return
    }

    res.status(204).send()
    return
  }

  const teamName = user.team?.trim()
  if (!teamName) {
    res.status(400).json({ error: 'Your account has no team set.' })
    return
  }

  const deleted = await store.deleteMatchForTeam(matchId, teamName)
  if (!deleted) {
    res.status(404).json({ error: 'Match not found.' })
    return
  }

  res.status(204).send()
})

app.get('/api/results', async (_req, res) => {
  const results = await store.getResults()
  res.json(results)
})

app.get('/api/tournaments', async (_req, res) => {
  const tournaments = await store.getTournaments()
  res.json(tournaments)
})

app.get('/api/team', async (req, res) => {
  const user = await getRequestUser(req.header('authorization'))
  const team = await store.getTeam(user?.id, user?.team)
  res.json(team)
})

app.get('/api/friendlies', async (_req, res) => {
  const friendlies = await store.getFriendlyRequests()
  res.json(friendlies)
})

app.get('/api/account/sport-stats', async (req, res) => {
  const user = await getRequestUser(req.header('authorization'))
  if (!user) {
    res.status(401).json({ error: 'Unauthorized.' })
    return
  }

  const sport = String(req.query.sport ?? '').trim()
  res.json(await store.getIndividualSportStats(user.id, sport))
})

app.get('/api/players', async (req, res) => {
  const sport = String(req.query.sport ?? '').trim()
  const players = await store.getPlayersBySport(sport)
  res.json({ players })
})

app.get('/api/referees', async (_req, res) => {
  const referees = await store.getReferees()
  res.json({ referees })
})

app.post('/api/referee/bookings/:requestId/respond', rateLimit('referee-respond', 30, 60_000), async (req, res) => {
  const user = await getRequestUser(req.header('authorization'))
  if (!user) {
    res.status(401).json({ error: 'Unauthorized.' })
    return
  }

  const status = (req.body as { status?: string }).status?.trim().toLowerCase()
  if (status !== 'accepted' && status !== 'declined') {
    res.status(400).json({ error: 'Respond with accepted or declined.' })
    return
  }

  const result = await store.respondToRefereeBooking(
    String(req.params.requestId ?? ''),
    user.id,
    user.name,
    status,
  )

  if (result.status === 'not-found') {
    res.status(404).json({ error: 'Booking not found.' })
    return
  }
  if (result.status === 'forbidden') {
    res.status(403).json({ error: 'That booking is not assigned to you.' })
    return
  }

  res.json({ booking: result.booking })
})

app.post('/api/referee/bookings/:requestId/report', rateLimit('referee-report', 20, 60_000), async (req, res) => {
  const user = await getRequestUser(req.header('authorization'))
  if (!user) {
    res.status(401).json({ error: 'Unauthorized.' })
    return
  }

  const body = req.body as { homeScore?: number; awayScore?: number; notes?: string }
  if (!Number.isFinite(body.homeScore) || !Number.isFinite(body.awayScore)) {
    res.status(400).json({ error: 'Enter both scores.' })
    return
  }

  const result = await store.submitRefereeReport(String(req.params.requestId ?? ''), user.id, user.name, {
    homeScore: Number(body.homeScore),
    awayScore: Number(body.awayScore),
    notes: body.notes,
  })

  if (result.status === 'not-found') {
    res.status(404).json({ error: 'Booking not found.' })
    return
  }
  if (result.status === 'forbidden') {
    res.status(403).json({ error: 'That booking is not assigned to you.' })
    return
  }

  res.json({ booking: result.booking, result: result.result })
})

// Referee board: games that still need a referee, and claiming one.
app.get('/api/referee/open', async (req, res) => {
  const user = await getRequestUser(req.header('authorization'))
  if (!user) {
    res.status(401).json({ error: 'Unauthorized.' })
    return
  }

  const [friendlies, matches] = await Promise.all([
    store.getUnclaimedFriendlies(),
    store.getUnclaimedMatches(),
  ])

  res.json({ friendlies, matches })
})

app.post('/api/referee/claim', rateLimit('referee-claim', 20, 60_000), async (req, res) => {
  const user = await getRequestUser(req.header('authorization'))
  if (!user) {
    res.status(401).json({ error: 'Unauthorized.' })
    return
  }

  if (normalizeRole(user.role) !== 'referee') {
    res.status(403).json({ error: 'Only referee accounts can claim a game.' })
    return
  }

  const body = req.body as { kind?: string; id?: string }
  const kind = body.kind?.trim()
  const id = body.id?.trim() ?? ''
  if ((kind !== 'friendly' && kind !== 'match') || !id) {
    res.status(400).json({ error: 'Provide the game type and id.' })
    return
  }

  const claimed =
    kind === 'friendly'
      ? await store.claimFriendlyAsReferee(id, user.id, user.name)
      : await store.claimMatchAsReferee(id, user.name)

  if (!claimed) {
    res.status(409).json({ error: 'Another referee already claimed this game.' })
    return
  }

  await store.logAudit({
    actorId: user.id,
    actorName: user.name,
    action: 'referee.claim',
    targetType: kind,
    targetId: id,
  })

  res.json({ claimed })
})

// Friendly bookings where the signed-in account is the assigned referee.
app.get('/api/referee/bookings', async (req, res) => {
  const user = await getRequestUser(req.header('authorization'))
  if (!user) {
    res.status(401).json({ error: 'Unauthorized.' })
    return
  }

  const bookings = await store.getRefereeBookings(user.id, user.name)
  res.json(bookings)
})

app.get('/api/notifications', async (req, res) => {
  const user = await getRequestUser(req.header('authorization'))
  if (!user) {
    res.status(401).json({ error: 'Unauthorized.' })
    return
  }

  const notifications = await store.getNotifications(user.id)
  res.json(notifications)
})

app.post('/api/notifications/:notificationId/read', async (req, res) => {
  const user = await getRequestUser(req.header('authorization'))
  if (!user) {
    res.status(401).json({ error: 'Unauthorized.' })
    return
  }

  const notificationId = req.params.notificationId?.trim()
  if (!notificationId) {
    res.status(400).json({ error: 'Missing notification id.' })
    return
  }

  const notification = await store.markNotificationRead(notificationId, user.id)
  if (!notification) {
    res.status(404).json({ error: 'Notification not found.' })
    return
  }

  res.json(notification)
})

app.post('/api/friendlies', async (req, res) => {
  const user = await getRequestUser(req.header('authorization'))
  if (!user) {
    res.status(401).json({ error: 'Unauthorized.' })
    return
  }

  const body = req.body as {
    teamName?: string
    contact?: string
    preferredDate?: string
    preferredTime?: string
    location?: string
    note?: string
    referee?: string
    sport?: string
    raceTo?: number
  }

  const missingFields: string[] = []
  if (!body.teamName) missingFields.push('opponent')
  if (!body.contact) missingFields.push('contact')
  if (!body.preferredDate) missingFields.push('date')
  if (!body.preferredTime) missingFields.push('time')
  if (!body.location) missingFields.push('venue')
  if (!body.note) missingFields.push('note')
  if (missingFields.length > 0) {
    res.status(400).json({ error: `Missing friendly request fields: ${missingFields.join(', ')}.` })
    return
  }

  const opponentType = (req.body as { opponentType?: string }).opponentType === 'player' ? 'player' : 'team'

  // Player challenges in individual sports are open to every account. A team
  // request — whatever the sport — must come from a captain, TM or coach, and
  // it is delivered to the invited club's management.
  const requiresManagement = opponentType === 'team' || !isIndividualSport(body.sport)
  if (requiresManagement && !allowedRoles.has(user.role.trim().toLowerCase())) {
    res.status(403).json({
      error:
        opponentType === 'player'
          ? 'Only TM, Coach, or captain can request team friendlies.'
          : 'Only a captain, TM or coach can send a team friendly request. Switch to a player challenge for individual sports.',
    })
    return
  }

  const requestedWhen = new Date(`${body.preferredDate}T${body.preferredTime || '00:00'}`).getTime()
  if (!Number.isFinite(requestedWhen) || requestedWhen <= Date.now()) {
    res.status(400).json({ error: 'Pick a date and time in the future.' })
    return
  }

  if (body.referee?.trim()) {
    const registered = await findRefereeByName(body.referee)
    if (!registered) {
      res.status(400).json({
        error: 'That referee is not registered on Kambumbu. Pick a registered referee.',
      })
      return
    }
  }

  const rawContact = (body.contact ?? '').trim()
  const contact = isEmailAddress(rawContact) ? rawContact : normalizeKenyanPhone(rawContact)
  if (!contact) {
    res.status(400).json({
      error: 'Use a Kenyan phone number (07XXXXXXXX / 01XXXXXXXX / +2547XXXXXXXX) or an email address.',
    })
    return
  }

  if (opponentType === 'team') {
    if (!user.team?.trim()) {
      res.status(400).json({ error: 'Set your team before requesting a team friendly.' })
      return
    }
    if (user.team.trim().toLowerCase() === body.teamName!.trim().toLowerCase()) {
      res.status(400).json({ error: 'Pick an opponent club — you cannot request a friendly against yourself.' })
      return
    }
    const registeredTeamNames = await store.getRegisteredTeamNames()
    if (!registeredTeamNames.includes(body.teamName!)) {
      res.status(400).json({ error: `${body.teamName} is not a registered team.` })
      return
    }
  }

  const raceTo = Number(body.raceTo)
  if (body.raceTo !== undefined && (!Number.isInteger(raceTo) || raceTo < 1 || raceTo > 15 || raceTo % 2 === 0)) {
    res.status(400).json({ error: 'Pick an odd race-to target: 1, 3, 5 … 15 racks.' })
    return
  }

  try {
    const request = await store.addFriendlyRequest({
      teamName: body.teamName!,
      contact,
      preferredDate: body.preferredDate!,
      preferredTime: body.preferredTime!,
      location: body.location!,
      note: body.note!,
      sport: body.sport,
      raceTo: body.raceTo !== undefined ? raceTo : undefined,
      opponentType,
      referee: body.referee,
    }, user.id)

    const data = typeof request === 'object' && request && 'toObject' in request ? request.toObject() : request
    res.status(201).json({
      ...data,
      invitePath: (data as { inviteToken?: string }).inviteToken
        ? `/friendlies/invite/${(data as { inviteToken?: string }).inviteToken}`
        : undefined,
    })
  } catch (error) {
    res.status(400).json({
      error: error instanceof Error ? error.message : 'Failed to create friendly request.',
    })
  }
})

app.get('/api/friendlies/invite/:token', async (req, res) => {
  const token = String(req.params.token ?? '').trim()
  const request = await store.getFriendlyRequestByToken(token)
  if (!request) {
    res.status(404).json({ error: 'This friendly invite is no longer available.' })
    return
  }
  res.json(request)
})

app.post('/api/friendlies/invite/:token/claim', async (req, res) => {
  const user = await getRequestUser(req.header('authorization'))
  if (!user) {
    res.status(401).json({ error: 'Log in with your team account to accept this invite.' })
    return
  }

  const token = String(req.params.token ?? '').trim()
  const result = await store.claimFriendlyInvite(token, user.id)
  if (result.status === 'ok') {
    res.status(201).json({ request: result.request, match: result.match })
    return
  }
  if (result.status === 'not-found') {
    res.status(404).json({ error: 'This friendly invite is no longer available.' })
    return
  }
  if (result.status === 'taken') {
    res.status(409).json({ error: 'This invite has already been accepted.' })
    return
  }
  if (result.status === 'self') {
    res.status(400).json({ error: 'You sent this invite — share the link with your opponent instead.' })
    return
  }
  if (result.status === 'forbidden') {
    res.status(403).json({
      error: "Only the invited team's captain, TM or coach can accept this invite.",
    })
    return
  }
  if (result.status === 'conflict') {
    res.status(409).json({ error: result.message })
    return
  }
  res.status(401).json({ error: 'Log in with your team account to accept this invite.' })
})

app.post('/api/friendlies/:requestId/accept', async (req, res) => {
  const user = await getRequestUser(req.header('authorization'))
  if (!user) {
    res.status(401).json({ error: 'Unauthorized.' })
    return
  }

  const requestId = req.params.requestId?.trim()
  if (!requestId) {
    res.status(400).json({ error: 'Missing request id.' })
    return
  }

  const result = await store.acceptFriendlyRequest(requestId, user.id)
  if (!result) {
    res.status(404).json({ error: 'Friendly request not found.' })
    return
  }
  if ('status' in result && result.status === 'conflict') {
    res.status(409).json({ error: result.message })
    return
  }

  res.json(result)
})

app.post('/api/friendlies/:requestId/decline', async (req, res) => {
  const user = await getRequestUser(req.header('authorization'))
  if (!user) {
    res.status(401).json({ error: 'Unauthorized.' })
    return
  }

  const requestId = req.params.requestId?.trim()
  if (!requestId) {
    res.status(400).json({ error: 'Missing request id.' })
    return
  }

  const result = await store.declineFriendlyRequest(requestId, user.id)
  if (!result) {
    res.status(404).json({ error: 'Friendly request not found.' })
    return
  }

  res.json(result)
})

app.patch('/api/friendlies/:requestId/status', async (req, res) => {
  const user = await getRequestUser(req.header('authorization'))
  if (!user) {
    res.status(401).json({ error: 'Unauthorized.' })
    return
  }

  const requestId = req.params.requestId?.trim()
  const status = (req.body as { status?: string }).status?.trim()
  if (!requestId || (status !== 'pending' && status !== 'accepted' && status !== 'declined')) {
    res.status(400).json({ error: 'A valid request id and status are required.' })
    return
  }

  const result = await store.updateFriendlyRequestStatus(requestId, status, user.id)
  if (!result) {
    res.status(404).json({ error: 'Friendly request not found.' })
    return
  }

  res.json(result)
})

// ─── Fixture generation helpers ───────────────────────────────────────────────

type Fixture = { home: string; away: string; round: number }

/** Standard round-robin using the rotation algorithm (Berger tables). */
function roundRobinFixtures(teams: string[]): Fixture[] {
  const list = teams.length % 2 === 0 ? [...teams] : [...teams, 'BYE']
  const n = list.length
  const rounds = n - 1
  const half = n / 2
  const fixtures: Fixture[] = []

  for (let r = 0; r < rounds; r++) {
    for (let i = 0; i < half; i++) {
      const home = list[i]
      const away = list[n - 1 - i]
      if (home !== 'BYE' && away !== 'BYE') {
        fixtures.push({ home, away, round: r + 1 })
      }
    }
    // Rotate all elements except the first (fixed pin)
    const last = list.pop()!
    list.splice(1, 0, last)
  }

  return fixtures
}

/** Double round-robin — home+away legs. */
function doubleRoundRobinFixtures(teams: string[]): Fixture[] {
  const leg1 = roundRobinFixtures(teams)
  const totalRounds = leg1.length > 0 ? Math.max(...leg1.map((f) => f.round)) : 0
  const leg2 = leg1.map((f) => ({ home: f.away, away: f.home, round: f.round + totalRounds }))
  return [...leg1, ...leg2]
}

/** Single-elimination knockout — seeds top half vs bottom half. */
function knockoutFixtures(teams: string[]): Fixture[] {
  // Pad to next power of two with BYE slots
  let size = 1
  while (size < teams.length) size *= 2
  const seeded = [...teams]
  while (seeded.length < size) seeded.push('BYE')

  const fixtures: Fixture[] = []
  let roundTeams = seeded
  let round = 1

  while (roundTeams.length > 1) {
    const nextRound: string[] = []
    for (let i = 0; i < roundTeams.length; i += 2) {
      const home = roundTeams[i]
      const away = roundTeams[i + 1]
      if (home !== 'BYE' && away !== 'BYE') {
        fixtures.push({ home, away, round })
      }
      // winner placeholder — only Round 1 fixtures are concrete
      nextRound.push(`W${round}-${i / 2 + 1}`)
    }
    roundTeams = nextRound
    round++
  }

  return fixtures
}

/** Group stage: split into groups of groupSize, round-robin within each group. */
function groupStageFixtures(teams: string[], groupSize = 4): Fixture[] {
  const fixtures: Fixture[] = []
  for (let g = 0; g * groupSize < teams.length; g++) {
    const group = teams.slice(g * groupSize, (g + 1) * groupSize)
    const groupFixtures = roundRobinFixtures(group)
    for (const f of groupFixtures) {
      fixtures.push({ ...f, round: f.round }) // rounds are local to group; kept as-is
    }
  }
  return fixtures
}

// ─── GET /api/tournaments/:id/fixtures ───────────────────────────────────────
app.get('/api/tournaments/:tournamentId/stats', async (req, res) => {
  const tournamentId = String(req.params.tournamentId ?? '').trim()
  const tournament = await store.getTournamentById(tournamentId)
  if (!tournament) {
    res.status(404).json({ error: 'Tournament not found.' })
    return
  }

  const registeredTeams: string[] = Array.isArray((tournament as { registeredTeams?: string[] }).registeredTeams)
    ? ((tournament as { registeredTeams?: string[] }).registeredTeams as string[])
    : []
  const tournamentSport = String((tournament as { sport?: string }).sport ?? '')
  const teamSet = new Set(registeredTeams)
  const tournamentFixtures = (await store.getFixturesForTournament(tournamentId)) as Array<Record<string, unknown>>
  const fixtures = tournamentFixtures.length
    ? tournamentFixtures
    : ((await store.getMatches()) as Array<Record<string, unknown>>).filter(
        (match) =>
          match.sport === tournamentSport &&
          teamSet.has(String(match.homeTeam ?? '')) &&
          teamSet.has(String(match.awayTeam ?? '')),
      )

  type Row = {
    team: string
    played: number
    won: number
    drawn: number
    lost: number
    goalsFor: number
    goalsAgainst: number
    goalDifference: number
    points: number
    form: Array<'W' | 'D' | 'L'>
  }
  type Result = { team: string; kickoff: number; outcome: 'W' | 'D' | 'L' }

  const scoreOf = (match: Record<string, unknown>) => ({
    home: Number(match.homeScore),
    away: Number(match.awayScore),
  })
  const isPlayed = (match: Record<string, unknown>) =>
    Number.isFinite(match.homeScore as number) && Number.isFinite(match.awayScore as number)

  const emptyRows = () =>
    new Map<string, Row>(
      registeredTeams.map((teamName) => [
        teamName,
        {
          team: teamName,
          played: 0,
          won: 0,
          drawn: 0,
          lost: 0,
          goalsFor: 0,
          goalsAgainst: 0,
          goalDifference: 0,
          points: 0,
          form: [],
        },
      ]),
    )

  const buildStandings = (rows: Map<string, Row>, results: Result[]) => {
    const formByTeam = new Map<string, Array<{ kickoff: number; outcome: 'W' | 'D' | 'L' }>>()
    for (const result of results) {
      const list = formByTeam.get(result.team) ?? []
      list.push({ kickoff: result.kickoff, outcome: result.outcome })
      formByTeam.set(result.team, list)
    }

    for (const row of rows.values()) {
      row.goalDifference = row.goalsFor - row.goalsAgainst
      row.form = (formByTeam.get(row.team) ?? [])
        .sort((a, b) => b.kickoff - a.kickoff)
        .slice(0, 5)
        .map((entry) => entry.outcome)
    }

    return [...rows.values()].sort((a, b) => {
      if (b.points !== a.points) return b.points - a.points
      if (b.goalDifference !== a.goalDifference) return b.goalDifference - a.goalDifference
      if (b.goalsFor !== a.goalsFor) return b.goalsFor - a.goalsFor
      return a.team.localeCompare(b.team, undefined, { sensitivity: 'base' })
    })
  }

  const playedFixtures = fixtures.filter(isPlayed)
  const rows = emptyRows()
  const results: Result[] = []

  for (const match of playedFixtures) {
    const homeTeam = String(match.homeTeam ?? '')
    const awayTeam = String(match.awayTeam ?? '')
    const home = rows.get(homeTeam)
    const away = rows.get(awayTeam)
    if (!home || !away) continue
    const { home: homeScore, away: awayScore } = scoreOf(match)
    const kickoff = new Date(String(match.kickoff ?? '')).getTime() || 0

    home.played += 1
    away.played += 1
    home.goalsFor += homeScore
    home.goalsAgainst += awayScore
    away.goalsFor += awayScore
    away.goalsAgainst += homeScore

    if (homeScore > awayScore) {
      home.won += 1
      home.points += 3
      away.lost += 1
    } else if (awayScore > homeScore) {
      away.won += 1
      away.points += 3
      home.lost += 1
    } else {
      home.drawn += 1
      away.drawn += 1
      home.points += 1
      away.points += 1
    }

    results.push(
      { team: homeTeam, kickoff, outcome: homeScore > awayScore ? 'W' : homeScore === awayScore ? 'D' : 'L' },
      { team: awayTeam, kickoff, outcome: awayScore > homeScore ? 'W' : homeScore === awayScore ? 'D' : 'L' },
    )
  }

  const standings = buildStandings(rows, results)

  // Tournament-wide totals.
  const totalGoals = playedFixtures.reduce((sum, match) => sum + scoreOf(match).home + scoreOf(match).away, 0)
  let biggestWin: {
    homeTeam: string
    awayTeam: string
    homeScore: number
    awayScore: number
    margin: number
    kickoff: string
  } | null = null
  for (const match of playedFixtures) {
    const { home, away } = scoreOf(match)
    const margin = Math.abs(home - away)
    if (margin > 0 && (!biggestWin || margin > biggestWin.margin)) {
      biggestWin = {
        homeTeam: String(match.homeTeam ?? ''),
        awayTeam: String(match.awayTeam ?? ''),
        homeScore: home,
        awayScore: away,
        margin,
        kickoff: String(match.kickoff ?? ''),
      }
    }
  }

  // Goals + assists.
  const scorerMap = new Map<string, { player: string; team: string; goals: number }>()
  const assistMap = new Map<string, { player: string; team: string; assists: number }>()
  for (const match of fixtures) {
    const goals = Array.isArray(match.goals) ? (match.goals as Array<Record<string, unknown>>) : []
    for (const goal of goals) {
      const scorer = String(goal.scorer ?? '').trim()
      const team = String(goal.team ?? '').trim()
      if (!scorer) continue
      const scorerKey = `${team}::${scorer.toLowerCase()}`
      const scorerRow = scorerMap.get(scorerKey) ?? { player: scorer, team, goals: 0 }
      scorerRow.goals += 1
      scorerMap.set(scorerKey, scorerRow)

      const assist = String(goal.assist ?? '').trim()
      if (assist) {
        const assistKey = `${team}::${assist.toLowerCase()}`
        const assistRow = assistMap.get(assistKey) ?? { player: assist, team, assists: 0 }
        assistRow.assists += 1
        assistMap.set(assistKey, assistRow)
      }
    }
  }

  const scorers = [...scorerMap.values()]
    .sort((a, b) => b.goals - a.goals || a.player.localeCompare(b.player))
    .slice(0, 10)
  const assists = [...assistMap.values()]
    .sort((a, b) => b.assists - a.assists || a.player.localeCompare(b.player))
    .slice(0, 10)

  const contributions = new Map<string, { player: string; team: string; goals: number; assists: number }>()
  for (const row of scorerMap.values()) {
    contributions.set(`${row.team}::${row.player.toLowerCase()}`, { ...row, assists: 0 })
  }
  for (const row of assistMap.values()) {
    const key = `${row.team}::${row.player.toLowerCase()}`
    const existing = contributions.get(key)
    if (existing) existing.assists = row.assists
    else contributions.set(key, { player: row.player, team: row.team, goals: 0, assists: row.assists })
  }
  const mvp =
    [...contributions.values()].sort(
      (a, b) => b.goals + b.assists - (a.goals + a.assists) || b.goals - a.goals || a.player.localeCompare(b.player),
    )[0] ?? null

  // Discipline and clean sheets.
  const disciplineMap = new Map<string, { team: string; yellow: number; red: number }>()
  for (const match of fixtures) {
    const events = Array.isArray(match.events) ? (match.events as Array<Record<string, unknown>>) : []
    for (const event of events) {
      const type = String(event.type ?? '').toLowerCase()
      if (type !== 'yellow' && type !== 'red') continue
      const team = String(event.team ?? '').trim()
      if (!team) continue
      const row = disciplineMap.get(team) ?? { team, yellow: 0, red: 0 }
      if (type === 'yellow') row.yellow += 1
      else row.red += 1
      disciplineMap.set(team, row)
    }
  }
  const discipline = [...disciplineMap.values()].sort(
    (a, b) => b.red - a.red || b.yellow - a.yellow || a.team.localeCompare(b.team),
  )

  const defenceMap = new Map<string, { team: string; played: number; cleanSheets: number; goalsAgainst: number }>()
  for (const match of playedFixtures) {
    const homeTeam = String(match.homeTeam ?? '')
    const awayTeam = String(match.awayTeam ?? '')
    const { home, away } = scoreOf(match)
    for (const [team, conceded] of [
      [homeTeam, away],
      [awayTeam, home],
    ] as Array<[string, number]>) {
      const row = defenceMap.get(team) ?? { team, played: 0, cleanSheets: 0, goalsAgainst: 0 }
      row.played += 1
      row.goalsAgainst += conceded
      if (conceded === 0) row.cleanSheets += 1
      defenceMap.set(team, row)
    }
  }
  const defence = [...defenceMap.values()].sort(
    (a, b) => b.cleanSheets - a.cleanSheets || a.goalsAgainst - b.goalsAgainst || a.team.localeCompare(b.team),
  )

  // Cumulative table after each round.
  const roundNumbers = [...new Set(fixtures.map((match) => Number(match.round) || 1))].sort((a, b) => a - b)
  const rounds = roundNumbers.map((round) => {
    const upTo = playedFixtures.filter((match) => (Number(match.round) || 1) <= round)
    const roundRows = emptyRows()
    const roundResults: Result[] = []
    for (const match of upTo) {
      const homeTeam = String(match.homeTeam ?? '')
      const awayTeam = String(match.awayTeam ?? '')
      const home = roundRows.get(homeTeam)
      const away = roundRows.get(awayTeam)
      if (!home || !away) continue
      const { home: homeScore, away: awayScore } = scoreOf(match)
      const kickoff = new Date(String(match.kickoff ?? '')).getTime() || 0
      home.played += 1
      away.played += 1
      home.goalsFor += homeScore
      home.goalsAgainst += awayScore
      away.goalsFor += awayScore
      away.goalsAgainst += homeScore
      if (homeScore > awayScore) {
        home.won += 1
        home.points += 3
        away.lost += 1
      } else if (awayScore > homeScore) {
        away.won += 1
        away.points += 3
        home.lost += 1
      } else {
        home.drawn += 1
        away.drawn += 1
        home.points += 1
        away.points += 1
      }
      roundResults.push(
        { team: homeTeam, kickoff, outcome: homeScore > awayScore ? 'W' : homeScore === awayScore ? 'D' : 'L' },
        { team: awayTeam, kickoff, outcome: awayScore > homeScore ? 'W' : homeScore === awayScore ? 'D' : 'L' },
      )
    }
    const scheduled = fixtures.filter((match) => (Number(match.round) || 1) === round)
    const played = scheduled.filter(isPlayed)
    return {
      round,
      scheduled: scheduled.length,
      played: played.length,
      goals: played.reduce((sum, match) => sum + scoreOf(match).home + scoreOf(match).away, 0),
      standings: buildStandings(roundRows, roundResults),
    }
  })

  res.json({
    totals: {
      scheduled: fixtures.length,
      played: playedFixtures.length,
      goals: totalGoals,
      avgGoalsPerMatch: playedFixtures.length ? Math.round((totalGoals / playedFixtures.length) * 100) / 100 : 0,
      biggestWin,
    },
    standings,
    rounds,
    discipline,
    defence,
    scorers,
    assists,
    mvp,
    efficiency: fixtures.length ? Math.round((playedFixtures.length / fixtures.length) * 100) : 0,
  })
})

app.get('/api/tournaments/:tournamentId/award-options', async (req, res) => {
  const tournamentId = String(req.params.tournamentId ?? '').trim()
  const tournament = (await store.getTournamentById(tournamentId)) as
    | { registeredTeams?: string[] }
    | null
  if (!tournament) {
    res.status(404).json({ error: 'Tournament not found.' })
    return
  }

  const teams = Array.isArray(tournament.registeredTeams) ? tournament.registeredTeams : []
  const playerMap = new Map<string, { name: string; team: string }>()
  for (const team of teams) {
    const squad = await store.getSquad(team)
    for (const player of squad ?? []) {
      const name = player.name?.trim()
      if (name) playerMap.set(`${team.toLowerCase()}::${name.toLowerCase()}`, { name, team })
    }
    const members = await store.getTeamMembers(team)
    for (const member of members) {
      const name = member.name?.trim()
      if (name) playerMap.set(`${team.toLowerCase()}::${name.toLowerCase()}`, { name, team })
    }
  }

  const fixtures = (await store.getFixturesForTournament(tournamentId)) as Array<Record<string, unknown>>
  for (const match of fixtures) {
    const goals = Array.isArray(match.goals) ? (match.goals as Array<Record<string, unknown>>) : []
    for (const goal of goals) {
      const name = String(goal.scorer ?? '').trim()
      const team = String(goal.team ?? '').trim()
      if (name && team) playerMap.set(`${team.toLowerCase()}::${name.toLowerCase()}`, { name, team })
    }
  }

  res.json({ teams, players: [...playerMap.values()] })
})

app.patch('/api/tournaments/:tournamentId/prizes', async (req, res) => {
  const user = await getRequestUser(req.header('authorization'))
  if (!user) {
    res.status(401).json({ error: 'Unauthorized.' })
    return
  }

  const tournamentId = String(req.params.tournamentId ?? '').trim()
  const tournament = await store.getTournamentById(tournamentId)
  if (!tournament) {
    res.status(404).json({ error: 'Tournament not found.' })
    return
  }
  const isOwner = Boolean(tournament.ownerTeam) && tournament.ownerTeam === user.team
  if (!isOwner && !isAdminRole(user.role)) {
    res.status(403).json({ error: 'Only the organiser or an admin can set prizes.' })
    return
  }

  const body = req.body as { prizes?: Array<{ position?: number; amount?: number; label?: string }> }
  if (!Array.isArray(body.prizes)) {
    res.status(400).json({ error: 'Prizes must be a list.' })
    return
  }

  const seen = new Set<number>()
  const prizes = []
  for (const entry of body.prizes) {
    const position = Number(entry.position)
    const amount = Number(entry.amount)
    if (!Number.isInteger(position) || position < 1 || position > 50 || seen.has(position)) {
      res.status(400).json({ error: 'Each prize needs a unique finishing position between 1 and 50.' })
      return
    }
    if (!Number.isFinite(amount) || amount < 0) {
      res.status(400).json({ error: 'Prize amounts must be zero or more.' })
      return
    }
    seen.add(position)
    prizes.push({
      position,
      amount: Math.round(amount),
      ...(entry.label?.trim() ? { label: entry.label.trim() } : {}),
    })
  }

  const updated = await store.updateTournament(tournamentId, { prizes: prizes.sort((a, b) => a.position - b.position) })
  if (!updated) {
    res.status(400).json({ error: 'Could not save the prizes.' })
    return
  }
  res.json((updated as { prizes?: unknown }).prizes ?? [])
})

app.patch('/api/tournaments/:tournamentId/awards', async (req, res) => {
  const user = await getRequestUser(req.header('authorization'))
  if (!user) {
    res.status(401).json({ error: 'Unauthorized.' })
    return
  }

  const tournamentId = String(req.params.tournamentId ?? '').trim()
  const tournament = (await store.getTournamentById(tournamentId)) as
    | { ownerTeam?: string; registeredTeams?: string[] }
    | null
  if (!tournament) {
    res.status(404).json({ error: 'Tournament not found.' })
    return
  }
  const isOwner = Boolean(tournament.ownerTeam) && tournament.ownerTeam === user.team
  if (!isOwner && !isAdminRole(user.role)) {
    res.status(403).json({ error: 'Only the organiser or an admin can set awards.' })
    return
  }

  const registeredTeams = Array.isArray(tournament.registeredTeams) ? tournament.registeredTeams : []
  const body = req.body as {
    awards?: Array<{
      id?: string
      title?: string
      category?: string
      team?: string
      player?: string
    }>
  }
  if (!Array.isArray(body.awards)) {
    res.status(400).json({ error: 'Awards must be a list.' })
    return
  }
  if (body.awards.length > 50) {
    res.status(400).json({ error: 'Too many awards (max 50).' })
    return
  }

  const awards = []
  for (const entry of body.awards) {
    const title = entry.title?.trim() ?? ''
    const category: 'team' | 'player' = entry.category === 'player' ? 'player' : 'team'
    if (!title) {
      res.status(400).json({ error: 'Every award needs a title.' })
      return
    }
    if (category === 'team') {
      const team = entry.team?.trim() ?? ''
      const canonical = registeredTeams.find((name) => name.toLowerCase() === team.toLowerCase())
      if (!canonical) {
        res.status(400).json({ error: `"${team || 'Unknown'}" is not a registered team in this tournament.` })
        return
      }
      awards.push({ id: entry.id?.trim() || crypto.randomUUID(), title, category, team: canonical })
    } else {
      const player = entry.player?.trim() ?? ''
      const team = entry.team?.trim() ?? ''
      if (!player || !team) {
        res.status(400).json({ error: 'Player awards need both the player and their team.' })
        return
      }
      const canonical = registeredTeams.find((name) => name.toLowerCase() === team.toLowerCase())
      if (!canonical) {
        res.status(400).json({ error: `"${team}" is not a registered team in this tournament.` })
        return
      }
      awards.push({ id: entry.id?.trim() || crypto.randomUUID(), title, category, team: canonical, player })
    }
  }

  const updated = await store.updateTournament(tournamentId, { awards })
  if (!updated) {
    res.status(400).json({ error: 'Could not save the awards.' })
    return
  }
  res.json((updated as { awards?: unknown }).awards ?? [])
})

app.get('/api/tournaments/:tournamentId/fixtures', async (req, res) => {
  const tournamentId = req.params.tournamentId?.trim()
  if (!tournamentId) {
    res.status(400).json({ error: 'Tournament id is required.' })
    return
  }

  const fixtures = await store.getFixturesForTournament(tournamentId)
  res.json(fixtures.map((m) => sanitizeMatchForViewer(m as MatchWithInteractions)))
})

// ─── POST /api/tournaments/:id/generate-fixtures ─────────────────────────────
app.post('/api/tournaments/:tournamentId/generate-fixtures', async (req, res) => {
  const user = await getRequestUser(req.header('authorization'))
  if (!user) {
    res.status(401).json({ error: 'Unauthorized.' })
    return
  }

  if (!allowedRoles.has(user.role.trim().toLowerCase())) {
    res.status(403).json({ error: 'Only TM, Coach, or captain can generate fixtures.' })
    return
  }

  const tournamentId = req.params.tournamentId?.trim()
  if (!tournamentId) {
    res.status(400).json({ error: 'Tournament id is required.' })
    return
  }

  const tournaments = await store.getTournaments()
  const tournament = tournaments.find((t) => t.id === tournamentId)
  if (!tournament) {
    res.status(404).json({ error: 'Tournament not found.' })
    return
  }

  if (tournament.ownerTeam !== user.team) {
    res.status(403).json({ error: 'Only the tournament owner can generate fixtures.' })
    return
  }

  const teams = [...new Set(tournament.registeredTeams.map((t) => t.trim()).filter(Boolean))]
  if (teams.length < 2) {
    res.status(400).json({ error: 'At least 2 registered teams are required to generate fixtures.' })
    return
  }

  if (!isIndividualSport(tournament.sport)) {
    const registeredTeamNames = await store.getRegisteredTeamNames()
    const unregisteredTeams = teams.filter((team) => !registeredTeamNames.includes(team))
    if (unregisteredTeams.length > 0) {
      res.status(400).json({ error: `These teams are not registered: ${unregisteredTeams.join(', ')}` })
      return
    }
  }

  // Check fixtures don't already exist
  const existing = await store.getFixturesForTournament(tournamentId)
  if (existing.length > 0) {
    res.status(409).json({ error: 'Fixtures have already been generated for this tournament.' })
    return
  }

  const format = tournament.format.toLowerCase()
  let pairs: Fixture[]

  if (format.includes('knockout') && !format.includes('group')) {
    pairs = knockoutFixtures(teams)
  } else if (format.includes('group')) {
    const groupFixtures = groupStageFixtures(teams, 4)
    const maxGroupRound = groupFixtures.length > 0 ? Math.max(...groupFixtures.map((f) => f.round)) : 0
    const knockoutPairs = knockoutFixtures(teams.slice(0, Math.min(teams.length, 8)))
    pairs = [
      ...groupFixtures,
      ...knockoutPairs.map((f) => ({ ...f, round: f.round + maxGroupRound })),
    ]
  } else {
    // League / Round Robin — double round-robin for home+away
    pairs = doubleRoundRobinFixtures(teams)
  }

  const sport = tournament.sport as string
  const category = format.includes('league') || format.includes('round robin') ? 'League' : 'Cup'

  const created = await Promise.all(
    pairs.map((pair) =>
      store.addMatch({
        homeTeam: pair.home,
        awayTeam: pair.away,
        venue: tournament.venue,
        kickoff: new Date(Date.now() + pair.round * 7 * 24 * 60 * 60 * 1000).toISOString(),
        durationMinutes: 90,
        category,
        sport,
        createdByTeam: user.team,
        createdByAccountId: user.id,
        tournamentId,
        round: pair.round,
      }),
    ),
  )

  res.status(201).json(created.map((m) => sanitizeMatchForViewer(m as MatchWithInteractions, user.id)))
})

app.get('/api/teams', async (req, res) => {
  const sport = String(req.query.sport ?? '').trim()
  const teams = await store.getTeams(sport)
  res.json({ teams })
})

app.get('/api/follows', async (req, res) => {
  const user = await getRequestUser(req.header('authorization'))
  if (!user) {
    res.status(401).json({ error: 'Unauthorized.' })
    return
  }

  const teams = await store.getFollowedTeams(user.id)
  res.json({ teams })
})

app.post('/api/follows', async (req, res) => {
  const user = await getRequestUser(req.header('authorization'))
  if (!user) {
    res.status(401).json({ error: 'Unauthorized.' })
    return
  }

  const team = (req.body as { team?: string }).team?.trim() ?? ''
  if (!team) {
    res.status(400).json({ error: 'Pick a team to follow.' })
    return
  }

  const followed = await store.followTeam(user.id, team)
  if (!followed) {
    res.status(400).json({ error: 'Could not follow that team.' })
    return
  }

  res.status(201).json({ team: followed })
})

app.delete('/api/follows/:team', async (req, res) => {
  const user = await getRequestUser(req.header('authorization'))
  if (!user) {
    res.status(401).json({ error: 'Unauthorized.' })
    return
  }

  const removed = await store.unfollowTeam(user.id, String(req.params.team ?? ''))
  if (!removed) {
    res.status(404).json({ error: 'You were not following that team.' })
    return
  }

  res.status(204).send()
})

app.get('/api/squad', async (req, res) => {
  const team = String(req.query.team ?? '').trim()
  if (!team) {
    res.status(400).json({ error: 'Missing team name.' })
    return
  }

  const squad = await store.getSquad(team)
  res.json({ squad })
})

// Squad editing is limited to the team's own management accounts.
app.post('/api/squad', async (req, res) => {
  const user = await getRequestUser(req.header('authorization'))
  if (!user) {
    res.status(401).json({ error: 'Unauthorized.' })
    return
  }
  if (!teamEditors.has(normalizeRole(user.role))) {
    res.status(403).json({ error: 'Only TM, Coach, captain, or an admin can edit a squad.' })
    return
  }

  const body = req.body as { team?: string; name?: string; number?: number; position?: string }
  const team = body.team?.trim() || user.team
  const name = body.name?.trim() ?? ''

  if (!team || !name) {
    res.status(400).json({ error: 'A player needs a name and a team.' })
    return
  }

  if (!canManageTeam(user, team)) {
    res.status(403).json({ error: 'You can only edit your own team’s squad.' })
    return
  }

  const player = await store.addPlayer({
    team,
    name,
    number: Number.isFinite(body.number) ? Number(body.number) : undefined,
    position: body.position,
  })
  res.status(201).json({ player })
})

app.patch('/api/squad/:playerId', async (req, res) => {
  const user = await getRequestUser(req.header('authorization'))
  if (!user) {
    res.status(401).json({ error: 'Unauthorized.' })
    return
  }
  if (!teamEditors.has(normalizeRole(user.role))) {
    res.status(403).json({ error: 'Only TM, Coach, captain, or an admin can edit a squad.' })
    return
  }

  const body = req.body as { team?: string; name?: string; number?: number; position?: string }
  const team = body.team?.trim() || user.team
  if (!team || !canManageTeam(user, team)) {
    res.status(403).json({ error: 'You can only edit your own team’s squad.' })
    return
  }

  const player = await store.updatePlayer(req.params.playerId ?? '', team, {
    name: body.name,
    number: Number.isFinite(body.number) ? Number(body.number) : undefined,
    position: body.position,
  })
  if (!player) {
    res.status(404).json({ error: 'Player not found.' })
    return
  }

  res.json({ player })
})

app.delete('/api/squad/:playerId', async (req, res) => {
  const user = await getRequestUser(req.header('authorization'))
  if (!user) {
    res.status(401).json({ error: 'Unauthorized.' })
    return
  }
  if (!teamEditors.has(normalizeRole(user.role))) {
    res.status(403).json({ error: 'Only TM, Coach, captain, or an admin can edit a squad.' })
    return
  }

  const team = String(req.query.team ?? '').trim() || user.team
  if (!team || !canManageTeam(user, team)) {
    res.status(403).json({ error: 'You can only edit your own team’s squad.' })
    return
  }

  const removed = await store.deletePlayer(req.params.playerId ?? '', team)
  if (!removed) {
    res.status(404).json({ error: 'Player not found.' })
    return
  }

  res.status(204).send()
})

app.get('/api/grounds', async (_req, res) => {
  const grounds = await store.getGrounds()
  res.json({ grounds })
})

// ─── Admin / moderation ──────────────────────────────────────────────────────
app.post('/api/admin/accounts', async (req, res) => {
  const user = await getRequestUser(req.header('authorization'))
  if (!user) {
    res.status(401).json({ error: 'Unauthorized.' })
    return
  }

  if (!isAdminRole(user.role)) {
    res.status(403).json({ error: 'Admins only.' })
    return
  }

  const body = req.body as {
    name?: string
    team?: string
    county?: string
    homeGround?: string
    role?: string
    sport?: string
    email?: string
    password?: string
  }
  const name = body.name?.trim() ?? ''
  const team = body.team?.trim() ?? ''
  const county = body.county?.trim() ?? ''
  const homeGround = body.homeGround?.trim() ?? ''
  const role = body.role?.trim() ?? ''
  const sport = body.sport?.trim() ?? ''
  const email = body.email?.trim().toLowerCase() ?? ''
  const password = body.password?.trim() ?? ''

  if (!name || !role || !sport || !email || !password) {
    res.status(400).json({ error: 'Missing required account fields.' })
    return
  }

  const requestedRole = normalizeRole(role)
  if (!publicRoles.has(requestedRole)) {
    res.status(400).json({ error: 'Choose a valid role.' })
    return
  }

  const isReferee = requestedRole === 'referee'
  if (!isReferee && team && (!county || !homeGround)) {
    res.status(400).json({ error: 'County and home ground are required when a team is set.' })
    return
  }

  const existingAccount = await store.findAccountByEmail(email)
  if (existingAccount) {
    res.status(409).json({ error: 'Email already registered.' })
    return
  }

  const account = await store.createAccount({
    name,
    team: isReferee ? '' : team,
    county: isReferee || !team ? '' : county,
    homeGround: isReferee || !team ? '' : homeGround,
    role: roleLabels[requestedRole],
    sport,
    email,
    password,
  })

  // Never return the password hash.
  res.status(201).json({
    id: account.id,
    name: account.name,
    team: account.team,
    county: account.county,
    homeGround: account.homeGround,
    role: account.role,
    sport: account.sport,
    email: account.email,
    createdAt: new Date().toISOString(),
  })
})

app.get('/api/admin/accounts', async (req, res) => {
  const user = await getRequestUser(req.header('authorization'))
  if (!user) {
    res.status(401).json({ error: 'Unauthorized.' })
    return
  }

  if (!isAdminRole(user.role)) {
    res.status(403).json({ error: 'Admins only.' })
    return
  }

  const accounts = await store.listAccounts()
  res.json(accounts)
})

app.patch('/api/admin/accounts/:accountId/role', async (req, res) => {
  const user = await getRequestUser(req.header('authorization'))
  if (!user) {
    res.status(401).json({ error: 'Unauthorized.' })
    return
  }

  if (!isAdminRole(user.role)) {
    res.status(403).json({ error: 'Admins only.' })
    return
  }

  const accountId = req.params.accountId?.trim()
  const requestedRole = normalizeRole((req.body as { role?: string }).role ?? '')
  if (!isSuperAdminRole(user.role) && isAdminRole(requestedRole)) {
    res.status(403).json({ error: 'Only a superadmin can grant admin roles.' })
    return
  }
  if (!accountId || !assignableRoles.has(requestedRole)) {
    res.status(400).json({ error: 'A valid account id and role are required.' })
    return
  }

  if (accountId === user.id) {
    res.status(400).json({ error: 'You cannot change your own role.' })
    return
  }

  const target = await store.findAccountById(accountId)
  if (!target) {
    res.status(404).json({ error: 'Account not found.' })
    return
  }

  // Admins can moderate members, but only a superadmin may remove privileged accounts.
  if (!isSuperAdminRole(user.role) && (isAdminRole(target.role) || isSuperAdminRole(target.role))) {
    res.status(403).json({ error: 'Only a superadmin can delete an admin account.' })
    return
  }

  if (isSuperAdminRole(target.role)) {
    res.status(403).json({ error: 'Superadmin roles can only be changed from the server CLI.' })
    return
  }

  const updated = await store.setAccountRole(accountId, roleLabels[requestedRole])
  if (!updated) {
    res.status(404).json({ error: 'Account not found.' })
    return
  }

  res.json(updated)
})

app.delete('/api/admin/accounts/:accountId', async (req, res) => {
  const user = await getRequestUser(req.header('authorization'))
  if (!user) {
    res.status(401).json({ error: 'Unauthorized.' })
    return
  }

  if (!isAdminRole(user.role)) {
    res.status(403).json({ error: 'Admins only.' })
    return
  }

  const accountId = req.params.accountId?.trim()
  if (!accountId) {
    res.status(400).json({ error: 'Account id is required.' })
    return
  }

  if (accountId === user.id) {
    res.status(400).json({ error: 'You cannot delete your own account.' })
    return
  }

  const target = await store.findAccountById(accountId)
  if (!target) {
    res.status(404).json({ error: 'Account not found.' })
    return
  }

  // Admins can moderate members, but only a superadmin may remove privileged accounts.
  if (!isSuperAdminRole(user.role) && (isAdminRole(target.role) || isSuperAdminRole(target.role))) {
    res.status(403).json({ error: 'Only a superadmin can delete an admin account.' })
    return
  }

  if (isSuperAdminRole(target.role)) {
    res.status(403).json({ error: 'Superadmin accounts cannot be deleted from the app.' })
    return
  }

  const deleted = await store.deleteAccount(accountId)
  if (!deleted) {
    res.status(404).json({ error: 'Account not found.' })
    return
  }

  res.status(204).send()
})

app.post('/api/auth/register', async (req, res) => {
  const body = req.body as {
    name?: string
    contact?: string
    email?: string
    phone?: string
    role?: string
    sport?: string
    password?: string
  }
  const name = body.name?.trim() ?? ''
  const rawContact = (body.contact ?? body.email ?? body.phone ?? '').trim()
  const role = body.role?.trim() ?? ''
  const sport = body.sport?.trim() ?? ''
  const password = body.password?.trim() ?? ''
  const isEmail = rawContact.includes('@')
  const email = isEmail ? rawContact.toLowerCase() : ''
  const phone = isEmail ? '' : normalizeKenyanPhone(rawContact) ?? ''

  if (!name || !role || !sport || !rawContact || !password) {
    res.status(400).json({ error: 'Missing required registration fields.' })
    return
  }

  if (isEmail ? !isEmailAddress(email) : !phone) {
    res.status(400).json({ error: 'Enter a valid phone number or email address.' })
    return
  }

  const requestedRole = normalizeRole(role)
  if (!publicRoles.has(requestedRole)) {
    res.status(400).json({ error: 'Choose a valid role.' })
    return
  }

  const contact = isEmail ? email : phone
  const existingAccount = await store.findAccountByContact(contact)
  if (existingAccount) {
    res.status(409).json({ error: 'That phone number or email is already registered.' })
    return
  }

  const account = await store.createAccount({
    name,
    // Team details are collected when the club is registered, not here.
    team: '',
    county: '',
    homeGround: '',
    role: roleLabels[requestedRole],
    sport,
    email: email || undefined,
    phone: phone || undefined,
    password,
  })

  // If this person was invited to a team by link, join them automatically.
  const invitedTeam = await store
    .claimTeamMemberInvitesForAccount(account.id, contact)
    .catch(() => null)
  const freshAccount = invitedTeam ? await store.findAccountById(account.id) : null
  const resolvedAccount = freshAccount ?? account

  const session = await store.createSession(account.id)

  // Registration must succeed even if email delivery fails, so report delivery
  // rather than throwing and let the UI offer a resend.
  let verificationEmailSent = false
  if (emailVerificationEnabled && email) {
    const delivery = await sendVerificationEmail(resolvedAccount).catch(() => ({ delivered: false }))
    verificationEmailSent = delivery.delivered
  } else {
    // No email address, or verification paused — treat the account as verified.
    await store.markEmailVerified(account.id).catch(() => undefined)
  }

  res.status(201).json({
    token: session.token,
    user: { ...sanitizeAccount(resolvedAccount), emailVerified: emailVerificationEnabled ? resolvedAccount.emailVerified : true },
    verificationEmailSent,
    emailVerification: emailVerificationEnabled,
    joinedTeam: invitedTeam?.teamName ?? null,
  })
})

app.post('/api/auth/login', async (req, res) => {
  const body = req.body as Partial<AccountRecord>
  const rawIdentifier = (body.email ?? (req.body as { identifier?: string }).identifier ?? '').trim()
  const identifier = rawIdentifier.includes('@')
    ? rawIdentifier.toLowerCase()
    : normalizeKenyanPhone(rawIdentifier) ?? rawIdentifier
  const password = body.password?.trim() ?? ''

  if (!identifier || !password) {
    res.status(400).json({ error: 'Email or phone number, and password, are required.' })
    return
  }

  const result = await store.authenticate(identifier, password)
  if (result.status === 'not-found') {
    res.status(404).json({ error: 'Account not found. Please register first.' })
    return
  }

  if (result.status === 'invalid') {
    res.status(401).json({ error: 'Invalid credentials.' })
    return
  }

  // Verification is opt-in: set REQUIRE_EMAIL_VERIFICATION=true to enforce it.
  if (
    result.account.emailVerified === false &&
    isEmailConfigured() &&
    process.env.REQUIRE_EMAIL_VERIFICATION?.trim() === 'true'
  ) {
    res.status(403).json({
      error: 'Verify your email before signing in. Check your inbox, or request a new link.',
      needsVerification: true,
    })
    return
  }

  const session = await store.createSession(result.account.id)

  res.json({
    token: session.token,
    user: sanitizeAccount(result.account),
  })
})

app.post('/api/auth/forgot-password', rateLimit('forgot', 5, 15 * 60_000), async (req, res) => {
  const email = (req.body as { email?: string }).email?.trim().toLowerCase() ?? ''

  // Always answer the same way so the endpoint cannot be used to probe accounts.
  const genericResponse = {
    message: 'If that email is registered, a reset link is on its way.',
    deliveryConfigured: isEmailConfigured(),
  }

  if (!email) {
    res.status(400).json({ error: 'Enter the email address on your account.' })
    return
  }

  const account = await store.findAccountByEmail(email)
  if (!account) {
    res.json(genericResponse)
    return
  }

  const issued = await store.createAuthToken(account.id, 'reset', 60)
  if (!issued) {
    res.json(genericResponse)
    return
  }

  if (!account.email) {
    res.json(genericResponse)
    return
  }

  const link = buildLink('/reset-password', issued.token)
  const delivery = await sendEmail({
    to: account.email,
    subject: 'Reset your Kambumbu password',
    text: `Hi ${account.name || 'there'},

Use this link within the next hour to choose a new password:
${link}

If you did not request this, you can safely ignore the email.`,
  })

  res.json({ ...genericResponse, deliveryConfigured: delivery.delivered || isEmailConfigured() })
})

app.post('/api/auth/reset-password', rateLimit('reset', 10, 15 * 60_000), async (req, res) => {
  const body = req.body as { token?: string; password?: string }
  const token = body.token?.trim() ?? ''
  const password = body.password?.trim() ?? ''

  if (!token || !password) {
    res.status(400).json({ error: 'Missing reset token or new password.' })
    return
  }

  if (password.length < 6) {
    res.status(400).json({ error: 'Choose a password with at least 6 characters.' })
    return
  }

  const accountId = await store.consumeAuthToken(token, 'reset')
  if (!accountId) {
    res.status(400).json({ error: 'That reset link is invalid or has expired. Request a new one.' })
    return
  }

  const account = await store.setAccountPassword(accountId, password)
  if (!account) {
    res.status(404).json({ error: 'Account not found.' })
    return
  }

  res.json({ message: 'Password updated. You can log in with your new password.' })
})

app.post('/api/auth/resend-verification-email', rateLimit('resend-verify-email', 5, 15 * 60_000), async (req, res) => {
  const email = (req.body as { email?: string }).email?.trim().toLowerCase() ?? ''
  const generic = {
    message: 'If that account still needs verification, a new link is on its way.',
    deliveryConfigured: isEmailConfigured(),
  }

  if (!email) {
    res.status(400).json({ error: 'Enter the email on your account.' })
    return
  }

  if (!emailVerificationEnabled) {
    res.json({
      message: 'Email verification is paused while we finish setting up mail delivery.',
      deliveryConfigured: isEmailConfigured(),
    })
    return
  }

  const account = await store.findAccountByEmail(email)
  if (account && account.emailVerified === false) {
    await sendVerificationEmail(account)
  }

  res.json(generic)
})

app.post('/api/auth/verify-email', async (req, res) => {
  const token = (req.body as { token?: string }).token?.trim() ?? ''
  if (!token) {
    res.status(400).json({ error: 'Missing verification token.' })
    return
  }

  const accountId = await store.consumeAuthToken(token, 'verify')
  if (!accountId) {
    res.status(400).json({ error: 'That verification link is invalid or has expired.' })
    return
  }

  await store.markEmailVerified(accountId)
  res.json({ message: 'Email verified. Thank you!' })
})

app.post('/api/auth/resend-verification', rateLimit('resend-verify', 5, 15 * 60_000), async (req, res) => {
  if (!emailVerificationEnabled) {
    res.json({ message: 'Email verification is paused while we finish setting up mail delivery.' })
    return
  }

  const user = await getRequestUser(req.header('authorization'))
  if (!user) {
    res.status(401).json({ error: 'Unauthorized.' })
    return
  }

  const account = await store.findAccountById(user.id)
  if (!account) {
    res.status(404).json({ error: 'Account not found.' })
    return
  }

  if (account.emailVerified !== false) {
    res.json({ message: 'Your email is already verified.' })
    return
  }

  const delivery = await sendVerificationEmail(account)
  res.json({
    message: delivery.delivered
      ? 'Verification link sent. Check your inbox.'
      : 'Email delivery is not configured on this server yet.',
  })
})

app.post('/api/auth/logout', async (req, res) => {
  const token = getBearerToken(req.header('authorization'))
  if (!token) {
    res.status(400).json({ error: 'Missing bearer token.' })
    return
  }

  await store.clearSession(token)
  res.status(204).send()
})

app.get('/api/auth/me', async (req, res) => {
  const user = await getRequestUser(req.header('authorization'))
  if (!user) {
    res.status(401).json({ error: 'Unauthorized.' })
    return
  }

  const account = await store.findAccountById(user.id)
  if (!account) {
    res.status(401).json({ error: 'Unauthorized.' })
    return
  }

  res.json({ user: sanitizeAccount(account) })
})

app.patch('/api/auth/me', async (req, res) => {
  const user = await getRequestUser(req.header('authorization'))
  if (!user) {
    res.status(401).json({ error: 'Unauthorized.' })
    return
  }

  const body = req.body as { team?: string; county?: string; homeGround?: string; avatar?: string; sports?: string[] }
  const hasProfileFields = body.team !== undefined || body.county !== undefined || body.homeGround !== undefined
  const hasAvatar = body.avatar !== undefined
  const hasSports = Array.isArray(body.sports)

  if (!hasProfileFields && !hasAvatar && !hasSports) {
    res.status(400).json({ error: 'Nothing to update.' })
    return
  }

  let account: Awaited<ReturnType<typeof store.updateAccountAvatar>> | null = null

  if (hasProfileFields) {
    const team = body.team?.trim() ?? ''
    const county = body.county?.trim() ?? ''
    const homeGround = body.homeGround?.trim() ?? ''

    if (team && (!county || !homeGround)) {
      res.status(400).json({ error: 'County and home ground are required when a team is set.' })
      return
    }

    account = await store.updateAccountProfile(
      user.id,
      team,
      team ? county : '',
      team ? homeGround : '',
    )
  }

  if (hasSports) {
    const sports = [...new Set(body.sports!.map((sport) => String(sport).trim()).filter(Boolean))].slice(0, 12)
    account = await store.updateAccountSports(user.id, sports)
  }

  if (hasAvatar) {
    const avatar = (body.avatar ?? '').trim()
    const isRemoteUrl = /^https?:\/\//i.test(avatar)
    const isDataUrl = /^data:image\/(png|jpeg|jpg|webp|gif);base64,[a-z0-9+/=]+$/i.test(avatar)

    if (avatar && !isRemoteUrl && !isDataUrl) {
      res.status(400).json({ error: 'Profile picture must be an image URL or an uploaded image.' })
      return
    }

    if (avatar.length > 600_000) {
      res.status(413).json({ error: 'That image is too large. Use one under 400 KB.' })
      return
    }

    account = await store.updateAccountAvatar(user.id, avatar)
  }

  if (!account) {
    res.status(404).json({ error: 'Account not found.' })
    return
  }

  res.json({ user: sanitizeAccount(account) })
})

app.post('/api/team', async (req, res) => {
  const user = await getRequestUser(req.header('authorization'))
  if (!user) {
    res.status(401).json({ error: 'Unauthorized.' })
    return
  }

  if (!teamEditors.has(user.role.trim().toLowerCase())) {
    res.status(403).json({ error: 'Only TM, Coach, captain, or an admin can create or edit a team.' })
    return
  }

  const body = req.body as Partial<TeamPayload> & { region?: string }
  const rawPhone = body.phone?.trim() ?? ''
  const phone = rawPhone ? normalizeKenyanPhone(rawPhone) : ''
  if (rawPhone && !phone) {
    res.status(400).json({ error: 'Use a Kenyan phone number (07XXXXXXXX / 01XXXXXXXX / +2547XXXXXXXX).' })
    return
  }

  const payload: TeamPayload = {
    name: body.name?.trim() ?? '',
    // "Region" on the form is stored as the county.
    county: (body.county ?? body.region)?.trim() ?? '',
    homeGround: body.homeGround?.trim() ?? '',
    phone: phone || undefined,
    manager: body.manager?.trim() || user.name,
  }

  if (!payload.name || !payload.county || !payload.homeGround) {
    res.status(400).json({ error: 'Team name, region and home ground are required.' })
    return
  }

  try {
    const updatedTeam = await store.setTeam(payload, user.id, user.team)
    res.status(201).json({ team: updatedTeam })
  } catch (error) {
    const status = (error as { status?: number }).status
    res.status(status ?? 500).json({
      error: error instanceof Error ? error.message : 'Could not save the team.',
    })
  }
})

// An existing club can have more than one official (TM, coach, captain). A new
// official selects that already-registered team instead of creating a duplicate.
app.post('/api/team/select', async (req, res) => {
  const user = await getRequestUser(req.header('authorization'))
  if (!user) {
    res.status(401).json({ error: 'Unauthorized.' })
    return
  }

  if (!teamEditors.has(user.role.trim().toLowerCase())) {
    res.status(403).json({ error: 'Only TM, Coach, captain, or an admin can manage a team.' })
    return
  }

  const body = req.body as { teamName?: string }
  const teamName = body.teamName?.trim() ?? ''
  if (!teamName) {
    res.status(400).json({ error: 'Select a registered team.' })
    return
  }

  try {
    const team = await store.selectTeamForOfficial(teamName, user.id)
    if (!team) {
      res.status(404).json({ error: 'That team is not registered yet.' })
      return
    }
    res.json({ team })
  } catch (error) {
    const status = (error as { status?: number }).status
    res.status(status ?? 500).json({
      error: error instanceof Error ? error.message : 'Could not select that team.',
    })
  }
})

// ─── Team invites: shareable link, join requests, member roles ───────────────

const teamMemberRoleLabels: Record<string, string> = {
  tm: 'TM',
  coach: 'Coach',
  captain: 'captain',
  player: 'player',
  fan: 'Fan',
}

const parseTeamMemberRole = (value?: string) => {
  const key = normalizeRole(value ?? '')
  return teamMemberRoleLabels[key] ?? ''
}

app.post('/api/team/invite', async (req, res) => {
  const user = await getRequestUser(req.header('authorization'))
  if (!user) {
    res.status(401).json({ error: 'Unauthorized.' })
    return
  }
  if (!teamEditors.has(user.role.trim().toLowerCase())) {
    res.status(403).json({ error: 'Only TM, Coach, captain, or an admin can invite players.' })
    return
  }
  const teamName = await resolveManagedTeamName(user)
  if (!teamName) {
    res.status(400).json({ error: 'Set up your team before inviting players.' })
    return
  }

  const invite = await store.ensureTeamInviteToken(teamName)
  if (!invite) {
    res.status(404).json({ error: 'Team not found. Save your team profile first.' })
    return
  }

  res.json({ token: invite.token, teamName: invite.teamName, path: `/team/join/${invite.token}` })
})

app.get('/api/teams/invite/:token', async (req, res) => {
  const token = String(req.params.token ?? '').trim()
  const team = await store.getTeamByInviteToken(token)
  if (!team) {
    res.status(404).json({ error: 'This team invite link is no longer valid.' })
    return
  }

  res.json({
    team: {
      name: team.name,
      manager: team.manager,
      county: team.county,
      homeGround: team.homeGround,
      level: team.level,
      bio: team.bio,
      logoUrl: team.logoUrl ?? '',
    },
  })
})

app.post('/api/teams/invite/:token/join', async (req, res) => {
  const user = await getRequestUser(req.header('authorization'))
  if (!user) {
    res.status(401).json({ error: 'Log in or create an account to join this team.' })
    return
  }

  const token = String(req.params.token ?? '').trim()
  const requestedRole = (req.body as { role?: string }).role === 'fan' ? 'fan' : 'player'
  const result = await store.createTeamJoinRequest(token, user.id, requestedRole)

  if (result.status === 'not-found') {
    res.status(404).json({ error: 'This team invite link is no longer valid.' })
    return
  }
  if (result.status === 'unauthorized') {
    res.status(401).json({ error: 'Log in or create an account to join this team.' })
    return
  }
  if (result.status === 'member') {
    res.status(409).json({ error: `You are already registered with ${result.teamName}.` })
    return
  }
  if (result.status === 'pending') {
    res.json({ status: 'pending', request: result.request, teamName: result.teamName })
    return
  }

  res.status(201).json({ status: 'created', request: result.request, teamName: result.teamName })
})

app.get('/api/team/join-requests', async (req, res) => {
  const user = await getRequestUser(req.header('authorization'))
  if (!user) {
    res.status(401).json({ error: 'Unauthorized.' })
    return
  }
  if (!teamEditors.has(user.role.trim().toLowerCase())) {
    res.status(403).json({ error: 'Only a team manager can see join requests.' })
    return
  }
  const teamName = await resolveManagedTeamName(user)
  if (!teamName) {
    res.status(403).json({ error: 'Only a team manager can see join requests.' })
    return
  }

  const requests = await store.getTeamJoinRequests(teamName)
  res.json({ requests })
})

app.post('/api/team/join-requests/:requestId', async (req, res) => {
  const user = await getRequestUser(req.header('authorization'))
  if (!user) {
    res.status(401).json({ error: 'Unauthorized.' })
    return
  }
  if (!teamEditors.has(user.role.trim().toLowerCase())) {
    res.status(403).json({ error: 'Only a team manager can answer join requests.' })
    return
  }
  const teamName = await resolveManagedTeamName(user)
  if (!teamName) {
    res.status(403).json({ error: 'Only a team manager can answer join requests.' })
    return
  }

  const requestId = String(req.params.requestId ?? '').trim()
  const body = req.body as { decision?: string; role?: string }
  const decision = body.decision === 'decline' ? 'decline' : 'approve'
  const roleLabel = parseTeamMemberRole(body.role) || parseTeamMemberRole('player')
  if (!requestId) {
    res.status(400).json({ error: 'Missing request id.' })
    return
  }

  const result = await store.decideTeamJoinRequest(requestId, teamName, decision, roleLabel, user.id)
  if (result.status === 'not-found') {
    res.status(404).json({ error: 'That join request no longer exists.' })
    return
  }
  if (result.status === 'forbidden') {
    res.status(403).json({ error: 'That request belongs to another team.' })
    return
  }
  if (result.status === 'already-handled') {
    res.status(409).json({ error: 'That request was already answered.' })
    return
  }
  if (result.status === 'account-missing') {
    res.status(404).json({ error: 'That account no longer exists.' })
    return
  }

  res.json(result)
})

// Lightweight invite link: Name + phone/email + role, added to the club at once.
app.post('/api/teams/invite/:token/member', async (req, res) => {
  const token = String(req.params.token ?? '').trim()
  const body = req.body as { name?: string; contact?: string; role?: string }
  const name = body.name?.trim() ?? ''
  const rawContact = body.contact?.trim() ?? ''
  const role = body.role === 'fan' ? 'fan' : 'player'
  const isEmail = rawContact.includes('@')
  const email = isEmail ? rawContact.toLowerCase() : ''
  const phone = isEmail ? '' : normalizeKenyanPhone(rawContact) ?? ''

  if (!name || !rawContact) {
    res.status(400).json({ error: 'Enter a name and a phone number or email address.' })
    return
  }
  if (isEmail ? !isEmailAddress(email) : !phone) {
    res.status(400).json({ error: 'Enter a valid phone number or email address.' })
    return
  }

  const result = await store.createTeamMemberInvite(token, name, isEmail ? email : phone, role)
  if (result.status === 'not-found') {
    res.status(404).json({ error: 'This team invite link is no longer valid.' })
    return
  }
  if (result.status === 'duplicate') {
    res.status(409).json({ error: `That contact is already on ${result.teamName}.` })
    return
  }
  if (result.status === 'member') {
    res.status(409).json({ error: `You are already on ${result.teamName}.` })
    return
  }
  if (result.status === 'linked') {
    res.status(201).json({ teamName: result.teamName, linked: true })
    return
  }

  res.status(201).json({ invite: result.invite, teamName: result.teamName })
})

app.get('/api/team/invited-members', async (req, res) => {
  const user = await getRequestUser(req.header('authorization'))
  if (!user) {
    res.status(401).json({ error: 'Unauthorized.' })
    return
  }
  if (!teamEditors.has(user.role.trim().toLowerCase())) {
    res.status(403).json({ error: 'Only a team manager can see invited members.' })
    return
  }
  const teamName = await resolveManagedTeamName(user)
  if (!teamName) {
    res.status(403).json({ error: 'Only a team manager can see invited members.' })
    return
  }

  const invites = await store.getTeamMemberInvites(teamName)
  res.json({ invites })
})

app.delete('/api/team/invited-members/:inviteId', async (req, res) => {
  const user = await getRequestUser(req.header('authorization'))
  if (!user) {
    res.status(401).json({ error: 'Unauthorized.' })
    return
  }
  if (!teamEditors.has(user.role.trim().toLowerCase())) {
    res.status(403).json({ error: 'Only a team manager can remove invited members.' })
    return
  }
  const teamName = await resolveManagedTeamName(user)
  if (!teamName) {
    res.status(403).json({ error: 'Only a team manager can remove invited members.' })
    return
  }

  const inviteId = String(req.params.inviteId ?? '').trim()
  const removed = await store.removeTeamMemberInvite(teamName, inviteId)
  if (!removed) {
    res.status(404).json({ error: 'That invite no longer exists.' })
    return
  }

  res.status(204).send()
})

app.get('/api/team/members', async (req, res) => {
  const user = await getRequestUser(req.header('authorization'))
  if (!user) {
    res.status(401).json({ error: 'Unauthorized.' })
    return
  }
  if (!teamEditors.has(user.role.trim().toLowerCase())) {
    res.status(403).json({ error: 'Only a team manager can see the member list.' })
    return
  }
  const teamName = await resolveManagedTeamName(user)
  if (!teamName) {
    res.status(403).json({ error: 'Only a team manager can see the member list.' })
    return
  }

  const members = await store.getTeamMembers(teamName)
  res.json({ members })
})

app.patch('/api/team/members/:accountId', async (req, res) => {
  const user = await getRequestUser(req.header('authorization'))
  if (!user) {
    res.status(401).json({ error: 'Unauthorized.' })
    return
  }
  if (!teamEditors.has(user.role.trim().toLowerCase())) {
    res.status(403).json({ error: 'Only a team manager can change roles.' })
    return
  }
  const teamName = await resolveManagedTeamName(user)
  if (!teamName) {
    res.status(403).json({ error: 'Only a team manager can change roles.' })
    return
  }

  const accountId = String(req.params.accountId ?? '').trim()
  const roleLabel = parseTeamMemberRole((req.body as { role?: string }).role)
  if (!accountId || !roleLabel) {
    res.status(400).json({ error: 'Pick a valid role: TM, coach, captain, player or fan.' })
    return
  }

  const result = await store.updateTeamMemberRole(teamName, accountId, roleLabel)
  if (result.status === 'not-found') {
    res.status(404).json({ error: 'That member is not part of your team.' })
    return
  }
  if (result.status === 'last-manager') {
    res.status(409).json({ error: 'A team needs at least one manager (TM, coach or captain).' })
    return
  }

  res.json(result)
})

app.post('/api/results', async (req, res) => {
  const user = await getRequestUser(req.header('authorization'))
  if (!user) {
    res.status(401).json({ error: 'Unauthorized.' })
    return
  }

  if (!allowedRoles.has(user.role.trim().toLowerCase())) {
    res.status(403).json({ error: 'Only TM, Coach, or captain can submit results.' })
    return
  }

  const body = req.body as {
    homeTeam?: string
    awayTeam?: string
    homeScore?: number
    awayScore?: number
    venue?: string
    playedOn?: string
    reportedBy?: string
    engagement?: {
      likes: number
      comments: number
      rating: number
      ratingCount: number
    }
  }

  if (
    !body.homeTeam ||
    !body.awayTeam ||
    body.homeScore === undefined ||
    body.awayScore === undefined ||
    !body.venue ||
    !body.playedOn ||
    !body.reportedBy
  ) {
    res.status(400).json({ error: 'Missing result fields.' })
    return
  }

  const result = await store.addResult({
    homeTeam: body.homeTeam,
    awayTeam: body.awayTeam,
    homeScore: body.homeScore,
    awayScore: body.awayScore,
    venue: body.venue,
    playedOn: body.playedOn,
    reportedBy: body.reportedBy,
    engagement: body.engagement,
  })

  res.status(201).json(result)
})

app.post('/api/tournaments', async (req, res) => {
  const user = await getRequestUser(req.header('authorization'))
  if (!user) {
    res.status(401).json({ error: 'Unauthorized.' })
    return
  }

  if (!allowedRoles.has(user.role.trim().toLowerCase())) {
    res.status(403).json({ error: 'Only TM, Coach, or captain can create a tournament.' })
    return
  }

  const body = req.body as {
    sport?: string
    format?: string
    name?: string
    period?: string
    startDate?: string
    endDate?: string
    venue?: string
    status?: 'upcoming' | 'registration open' | 'ongoing'
    type?: 'open' | 'closed'
    registeredTeams?: string[]
    maxTeams?: number
    entryFee?: number
  }

  if (!body.sport || !body.format || !body.name || !body.period || !body.venue || !body.status) {
    res.status(400).json({ error: 'Missing tournament fields.' })
    return
  }

  const maxTeams = body.maxTeams !== undefined ? Number(body.maxTeams) : undefined
  if (maxTeams !== undefined && (!Number.isInteger(maxTeams) || maxTeams < 2)) {
    res.status(400).json({ error: 'maxTeams must be an integer of 2 or more.' })
    return
  }

  const type = body.type === 'closed' ? 'closed' : 'open'
  if (type === 'open' && maxTeams === undefined) {
    res.status(400).json({ error: 'Open tournaments require a team limit.' })
    return
  }

  const requestedTeams = Array.isArray(body.registeredTeams)
    ? [
        ...new Set(
          body.registeredTeams
            .map((team) => (typeof team === 'string' ? team.trim() : ''))
            .filter(Boolean),
        ),
      ]
    : []

  if (requestedTeams.length > 0 && !isIndividualSport(body.sport)) {
    const registeredTeamNames = await store.getRegisteredTeamNames()
    const unregistered = requestedTeams.filter((team) => !registeredTeamNames.includes(team))
    if (unregistered.length > 0) {
      res.status(400).json({ error: `These teams are not registered: ${unregistered.join(', ')}` })
      return
    }
  }

  const tournament = await store.addTournament({
    sport: body.sport.trim(),
    format: body.format.trim(),
    name: body.name.trim(),
    period: body.period.trim(),
    startDate: body.startDate,
    endDate: body.endDate,
    venue: body.venue.trim(),
    status: body.status,
    type,
    ownerTeam: user.team,
    registeredTeams: requestedTeams,
    maxTeams,
    entryFee: Number.isFinite(Number(body.entryFee)) ? Math.max(0, Number(body.entryFee)) : 0,
  })

  if (requestedTeams.length > 0) {
    await store.notifyTournamentTeams(tournament.id, requestedTeams)
  }

  res.status(201).json(tournament)
})

// The organiser (or an admin) can edit a tournament at any time.
app.patch('/api/tournaments/:tournamentId', async (req, res) => {
  const user = await getRequestUser(req.header('authorization'))
  if (!user) {
    res.status(401).json({ error: 'Unauthorized.' })
    return
  }

  const tournamentId = String(req.params.tournamentId ?? '')
  const tournament = await store.getTournamentById(tournamentId)
  if (!tournament) {
    res.status(404).json({ error: 'Tournament not found.' })
    return
  }

  const isOwner = Boolean(tournament.ownerTeam) && tournament.ownerTeam === user.team
  if (!isOwner && !isAdminRole(user.role)) {
    res.status(403).json({ error: 'Only the organiser or an admin can edit this tournament.' })
    return
  }

  const body = req.body as {
    name?: string
    venue?: string
    period?: string
    startDate?: string
    endDate?: string
    status?: string
    maxTeams?: number
    entryFee?: number
    type?: string
  }

  if (body.maxTeams !== undefined && (!Number.isInteger(Number(body.maxTeams)) || Number(body.maxTeams) < 2)) {
    res.status(400).json({ error: 'Team limit must be a whole number of 2 or more.' })
    return
  }

  const updated = await store.updateTournament(tournamentId, body)
  if (!updated) {
    res.status(400).json({ error: 'Nothing to update.' })
    return
  }

  await store.logAudit({
    actorId: user.id,
    actorName: user.name,
    action: 'tournament.update',
    targetType: 'tournament',
    targetId: tournamentId,
    detail: (updated as { name?: string }).name ?? '',
  })

  res.json(updated)
})

// A participating team confirms or declines availability.
app.post('/api/tournaments/:tournamentId/confirm', async (req, res) => {
  const user = await getRequestUser(req.header('authorization'))
  if (!user) {
    res.status(401).json({ error: 'Unauthorized.' })
    return
  }

  const teamName = user.team?.trim() ?? ''
  const status = (req.body as { status?: string }).status?.trim().toLowerCase()
  if (!teamName || (status !== 'accepted' && status !== 'declined')) {
    res.status(400).json({ error: 'Confirm as accepted or declined from a team account.' })
    return
  }

  const updated = await store.setTeamConfirmation(
    String(req.params.tournamentId ?? ''),
    teamName,
    status,
  )
  if (!updated) {
    res.status(404).json({ error: 'Tournament not found.' })
    return
  }

  res.json({ teamConfirmations: updated.teamConfirmations })
})

app.patch('/api/tournaments/:tournamentId/teams', async (req, res) => {
  const user = await getRequestUser(req.header('authorization'))
  if (!user) {
    res.status(401).json({ error: 'Unauthorized.' })
    return
  }

  if (!allowedRoles.has(user.role.trim().toLowerCase())) {
    res.status(403).json({ error: 'Only TM, Coach, or captain can manage tournament teams.' })
    return
  }

  const tournamentId = req.params.tournamentId?.trim()
  if (!tournamentId) {
    res.status(400).json({ error: 'Tournament id is required.' })
    return
  }

  const body = req.body as { teams?: unknown }
  if (!Array.isArray(body.teams)) {
    res.status(400).json({ error: 'A teams array is required.' })
    return
  }

  const teams = body.teams.filter((team): team is string => typeof team === 'string')
  const normalizedTeams = teams.map((team) => team.trim()).filter(Boolean)
  const registeredTeamNames = await store.getRegisteredTeamNames()
  const unregistered = [
    ...new Set(normalizedTeams.filter((team) => !registeredTeamNames.includes(team))),
  ]

  if (unregistered.length > 0) {
    res.status(400).json({ error: `These teams are not registered: ${unregistered.join(', ')}` })
    return
  }

  const existingFixtures = await store.getFixturesForTournament(tournamentId)
  if (existingFixtures.length > 0) {
    res.status(409).json({ error: 'Fixtures already exist. Delete them before changing the roster.' })
    return
  }

  const tournamentDoc = await store.getTournamentById(tournamentId)
  if (!tournamentDoc) {
    res.status(404).json({ error: 'Tournament not found.' })
    return
  }

  const ownerOrAdmin =
    (Boolean(tournamentDoc.ownerTeam) && tournamentDoc.ownerTeam === user.team) || isAdminRole(user.role)

  if ((tournamentDoc.type ?? 'open') === 'open') {
    if (!ownerOrAdmin) {
      res.status(403).json({ error: 'Only the tournament owner can set the roster.' })
      return
    }
    if (tournamentDoc.maxTeams && normalizedTeams.length > tournamentDoc.maxTeams) {
      res.status(409).json({ error: `This tournament allows at most ${tournamentDoc.maxTeams} teams.` })
      return
    }

    const updatedOpen = await store.replaceRegisteredTeams(tournamentId, normalizedTeams)
    await store.notifyTournamentTeams(tournamentId, normalizedTeams)
    res.json(updatedOpen)
    return
  }

  const result = await store.setTournamentTeams(tournamentId, user.team ?? '', normalizedTeams)

  if (result.status === 'not-found') {
    res.status(404).json({ error: 'Tournament not found.' })
    return
  }

  if (result.status === 'not-closed') {
    res.status(400).json({ error: 'Only closed tournaments have an owner-defined roster.' })
    return
  }

  if (result.status === 'forbidden') {
    res.status(403).json({ error: 'Only the tournament owner can set the roster.' })
    return
  }

  if (result.status === 'started') {
    res.status(409).json({ error: 'The roster cannot change after the tournament starts.' })
    return
  }

  if (result.status === 'too-few') {
    res.status(400).json({ error: 'Select at least 2 teams.' })
    return
  }

  if (result.status === 'too-many') {
    res.status(400).json({ error: 'Too many teams for this tournament.' })
    return
  }

  res.json(result.tournament)
})

app.post('/api/tournaments/:tournamentId/register', async (req, res) => {
  const user = await getRequestUser(req.header('authorization'))
  if (!user) {
    res.status(401).json({ error: 'Unauthorized.' })
    return
  }

  const tournamentId = req.params.tournamentId?.trim()
  if (!tournamentId) {
    res.status(400).json({ error: 'Tournament id is required.' })
    return
  }

  const details = await store.getTournamentById(tournamentId)
  if (!details) {
    res.status(404).json({ error: 'Tournament not found.' })
    return
  }

  // Individual sports are open to every account; team sports need a manager.
  const individual = isIndividualSport(details.sport)
  if (!individual) {
    if (!allowedRoles.has(user.role.trim().toLowerCase())) {
      res.status(403).json({ error: 'Only TM, Coach, or captain can register a team to a team-sport tournament.' })
      return
    }
    if (!user.team?.trim()) {
      res.status(400).json({ error: 'Your account has no team set.' })
      return
    }
  }

  // Individuals join under their own name; team sports register the club.
  const teamName = individual ? user.team?.trim() || user.name.trim() : user.team?.trim() || ''
  if (!teamName) {
    res.status(400).json({ error: 'Could not determine a participant name for this tournament.' })
    return
  }

  const entryFee = details.entryFee ?? 0
  if (entryFee > 0) {
    const paid = await store.getPaidRegistration(tournamentId, teamName)
    if (!paid) {
      res.status(402).json({
        error: `This tournament costs Ksh ${entryFee}. Pay the entry fee to register.`,
        entryFee,
      })
      return
    }
  }

  const tournament = await store.registerTeamForTournament(tournamentId, teamName)
  if (!tournament) {
    res.status(404).json({ error: 'Tournament not found.' })
    return
  }

  if (tournament === 'full') {
    res.status(409).json({ error: 'This tournament is full. No more teams can register.' })
    return
  }

  if (tournament === 'closed') {
    res.status(409).json({ error: 'Registration is not open for this tournament.' })
    return
  }

  res.json(tournament)
})

// ─── Tournament payments (M-Pesa ledger) ────────────────────────────────────
app.get('/api/tournaments/:tournamentId/payments', async (req, res) => {
  const user = await getRequestUser(req.header('authorization'))
  if (!user) {
    res.status(401).json({ error: 'Unauthorized.' })
    return
  }

  const tournamentId = String(req.params.tournamentId ?? '')
  const tournament = await store.getTournamentById(tournamentId)
  if (!tournament) {
    res.status(404).json({ error: 'Tournament not found.' })
    return
  }

  const isOwner = Boolean(tournament.ownerTeam) && tournament.ownerTeam === user.team
  const payments = await store.getPaymentsForTournament(tournamentId)
  const visible = isAdminRole(user.role) || isOwner
    ? payments
    : payments.filter((payment) => (payment as { team?: string }).team === user.team)

  res.json({ payments: visible, entryFee: tournament.entryFee ?? 0, mpesaConfigured: isMpesaConfigured() })
})

app.post('/api/tournaments/:tournamentId/payments', rateLimit('payments', 20, 60_000), async (req, res) => {
  const user = await getRequestUser(req.header('authorization'))
  if (!user) {
    res.status(401).json({ error: 'Unauthorized.' })
    return
  }

  if (!teamEditors.has(user.role.trim().toLowerCase())) {
    res.status(403).json({ error: 'Only team management can pay an entry fee.' })
    return
  }

  const teamName = user.team?.trim()
  const tournamentId = String(req.params.tournamentId ?? '')
  const tournament = await store.getTournamentById(tournamentId)

  if (!teamName) {
    res.status(400).json({ error: 'Set your team before paying an entry fee.' })
    return
  }
  if (!tournament) {
    res.status(404).json({ error: 'Tournament not found.' })
    return
  }

  const entryFee = tournament.entryFee ?? 0
  if (entryFee <= 0) {
    res.json({ payment: null, message: 'This tournament is free to enter.' })
    return
  }

  const existing = await store.getPaidRegistration(tournamentId, teamName)
  if (existing) {
    res.json({ payment: existing, message: 'Entry fee already paid.' })
    return
  }

  const rawPhone = String((req.body as { phone?: string }).phone ?? '').trim()
  const phone = rawPhone ? normalizeKenyanPhone(rawPhone) ?? '' : ''
  if (rawPhone && !phone) {
    res.status(400).json({ error: 'Enter a Kenyan M-Pesa number, e.g. 0712 345 678.' })
    return
  }
  const payment = (await store.createPayment({
    tournamentId,
    team: teamName,
    accountId: user.id,
    amount: entryFee,
    phone,
  })) as { id: string }

  if (isMpesaConfigured() && phone) {
    const stk = await initiateStkPush({
      phone,
      amount: entryFee,
      accountReference: `T${tournamentId.slice(-6)}`,
      description: `${tournament.name} entry fee`,
    })

    if (stk.initiated && stk.reference) {
      await store.updatePaymentReference(payment.id, stk.reference)
    }

    res.status(201).json({ payment, mpesa: stk })
    return
  }

  res.status(201).json({
    payment,
    mpesa: {
      initiated: false,
      message: 'M-Pesa is not configured yet. An organiser can confirm the cash payment.',
    },
  })
})

app.post('/api/payments/:paymentId/confirm', async (req, res) => {
  const user = await getRequestUser(req.header('authorization'))
  if (!user) {
    res.status(401).json({ error: 'Unauthorized.' })
    return
  }

  const body = req.body as { receipt?: string; notes?: string }
  const paid = await store.markPaymentPaid(String(req.params.paymentId ?? ''), body.receipt, body.notes)
  if (!paid) {
    res.status(404).json({ error: 'Payment not found.' })
    return
  }

  const payment = paid as { tournamentId: string; team: string; amount: number }
  const tournament = await store.getTournamentById(payment.tournamentId)
  if (tournament && !isAdminRole(user.role) && tournament.ownerTeam !== user.team) {
    res.status(403).json({ error: 'Only the organiser can confirm payments.' })
    return
  }

  // Paying the fee is what unlocks registration.
  if (tournament) {
    await store.registerTeamForTournament(payment.tournamentId, payment.team).catch(() => undefined)
  }

  await store.logAudit({
    actorId: user.id,
    actorName: user.name,
    action: 'payment.confirm',
    targetType: 'payment',
    targetId: String(req.params.paymentId ?? ''),
    detail: `Ksh ${(paid as { amount?: number }).amount ?? ''} · ${(paid as { team?: string }).team ?? ''}`,
  })

  res.json({ payment: paid })
})

// Safaricom calls this after the payer approves the STK prompt.
app.post('/api/payments/mpesa/callback', async (req, res) => {
  const callback = (req.body as {
    Body?: { stkCallback?: { CheckoutRequestID?: string; ResultCode?: number; CallbackMetadata?: { Item?: Array<{ Name?: string; Value?: unknown }> } } }
  })?.Body?.stkCallback

  if (callback?.CheckoutRequestID) {
    const items = callback.CallbackMetadata?.Item ?? []
    const receipt = items.find((item) => item.Name === 'MpesaReceiptNumber')?.Value

    if (callback.ResultCode === 0) {
      await store.markPaymentPaidByReference(callback.CheckoutRequestID, String(receipt ?? ''))
    } else {
      await store.markPaymentFailedByReference(callback.CheckoutRequestID, `Result code ${callback.ResultCode}`)
    }
  }

  res.json({ ResultCode: 0, ResultDesc: 'Accepted' })
})

// ─── Admin: audit log, content reports, CSV export ──────────────────────────
const requireSuperAdmin = async (req: express.Request, res: express.Response) => {
  const user = await getRequestUser(req.header('authorization'))
  if (!user) {
    res.status(401).json({ error: 'Unauthorized.' })
    return null
  }
  if (!isSuperAdminRole(user.role)) {
    res.status(403).json({ error: 'Superadmins only.' })
    return null
  }
  return user
}

app.get('/api/admin/audit', async (req, res) => {
  const user = await requireSuperAdmin(req, res)
  if (!user) {
    return
  }
  res.json(await store.getAuditLog(300))
})

app.get('/api/admin/reports', async (req, res) => {
  const user = await requireSuperAdmin(req, res)
  if (!user) {
    return
  }
  res.json(await store.getContentReports())
})

app.post('/api/admin/reports/:reportId/resolve', async (req, res) => {
  const user = await requireSuperAdmin(req, res)
  if (!user) {
    return
  }

  const resolved = await store.resolveContentReport(String(req.params.reportId ?? ''))
  if (!resolved) {
    res.status(404).json({ error: 'Report not found.' })
    return
  }

  await store.logAudit({
    actorId: user.id,
    actorName: user.name,
    action: 'report.resolve',
    targetType: 'report',
    targetId: String(req.params.reportId ?? ''),
  })

  res.json(resolved)
})

// Any signed-in user can flag a match or comment for moderation.
app.post('/api/reports', rateLimit('reports', 20, 60_000), async (req, res) => {
  const user = await getRequestUser(req.header('authorization'))
  if (!user) {
    res.status(401).json({ error: 'Unauthorized.' })
    return
  }

  const body = req.body as { matchId?: string; commentId?: string; reason?: string }
  const reason = body.reason?.trim() ?? ''
  if (!reason) {
    res.status(400).json({ error: 'Tell us what is wrong with this content.' })
    return
  }

  const report = await store.createContentReport({
    reporterAccountId: user.id,
    reporterName: user.name,
    matchId: body.matchId?.trim(),
    commentId: body.commentId?.trim(),
    reason,
  })

  res.status(201).json(report)
})

const toCsv = (rows: Array<Record<string, unknown>>) => {
  if (rows.length === 0) {
    return ''
  }
  const headers = Object.keys(rows[0])
  const escape = (value: unknown) => `"${String(value ?? '').replace(/"/g, '""')}"`
  return [headers.join(','), ...rows.map((row) => headers.map((header) => escape(row[header])).join(','))].join('\n')
}

app.get('/api/admin/export/:kind.csv', async (req, res) => {
  const user = await requireSuperAdmin(req, res)
  if (!user) {
    return
  }

  const kind = String(req.params.kind ?? '')
  if (!['accounts', 'matches', 'results', 'payments'].includes(kind)) {
    res.status(400).json({ error: 'Unknown export.' })
    return
  }

  const rows = await store.exportRows(kind)
  res.setHeader('Content-Type', 'text/csv; charset=utf-8')
  res.setHeader('Content-Disposition', `attachment; filename="futa-${kind}.csv"`)
  res.send(toCsv(rows))
})

// Superadmin: assign an existing account to a team with a team-management role.
app.patch('/api/admin/accounts/:accountId/team', async (req, res) => {
  const user = await getRequestUser(req.header('authorization'))
  if (!user) {
    res.status(401).json({ error: 'Unauthorized.' })
    return
  }
  if (!isAdminRole(user.role)) {
    res.status(403).json({ error: 'Admins only.' })
    return
  }

  const accountId = String(req.params.accountId ?? '')
  const body = req.body as { role?: string; team?: string; county?: string; homeGround?: string }
  const role = normalizeRole(body.role ?? '')
  const team = body.team?.trim() ?? ''

  if (!['tm', 'coach', 'captain', 'player', 'fan', 'referee'].includes(role)) {
    res.status(400).json({ error: 'Choose a role: TM, Coach, captain, player, fan or referee.' })
    return
  }

  if (role !== 'referee' && role !== 'fan' && role !== 'player' && !team) {
    res.status(400).json({ error: 'Pick the team this person will manage.' })
    return
  }

  if (team) {
    const registeredTeamNames = await store.getRegisteredTeamNames()
    if (!registeredTeamNames.includes(team)) {
      res.status(400).json({ error: `${team} is not a registered team yet. Add the team first.` })
      return
    }
  }

  const account = await store.assignAccountTeam(accountId, {
    role,
    team: role === 'referee' ? '' : team,
    county: body.county,
    homeGround: body.homeGround,
  })

  if (!account) {
    res.status(404).json({ error: 'Account not found.' })
    return
  }

  await store.logAudit({
    actorId: user.id,
    actorName: user.name,
    action: 'account.assign-team',
    targetType: 'account',
    targetId: accountId,
    detail: `${role}${team ? ` · ${team}` : ''}`,
  })

  res.json(account)
})

// Superadmin: create a team (optionally owned by an existing account).
app.post('/api/admin/teams', async (req, res) => {
  const user = await getRequestUser(req.header('authorization'))
  if (!user) {
    res.status(401).json({ error: 'Unauthorized.' })
    return
  }
  if (!isAdminRole(user.role)) {
    res.status(403).json({ error: 'Admins only.' })
    return
  }

  const body = req.body as Partial<TeamPayload> & { ownerAccountId?: string; ownerEmail?: string }
  const payload: TeamPayload = {
    name: body.name?.trim() ?? '',
    manager: body.manager?.trim() ?? '',
    county: body.county?.trim() ?? '',
    homeGround: body.homeGround?.trim() ?? '',
    level: (body.level as TeamPayload['level']) ?? 'Amateur',
    bio: body.bio?.trim() ?? '',
    logoUrl: body.logoUrl?.trim() || undefined,
  }

  if (!payload.name || !payload.manager || !payload.county || !payload.homeGround || !payload.bio) {
    res.status(400).json({ error: 'Missing team fields (name, manager, county, ground, bio).' })
    return
  }

  const ownerEmail = body.ownerEmail?.trim().toLowerCase()
  const owner = ownerEmail ? await store.findAccountByEmail(ownerEmail) : null
  if (ownerEmail && !owner) {
    res.status(404).json({ error: 'No account found with that email.' })
    return
  }

  const created = await store.setTeam(payload, owner?.id ?? user.id, owner?.team || undefined)

  if (owner) {
    await store.assignAccountTeam(owner.id, {
      role: owner.role,
      team: created.name,
      county: created.county,
      homeGround: created.homeGround,
    })
  }

  await store.logAudit({
    actorId: user.id,
    actorName: user.name,
    action: 'team.create',
    targetType: 'team',
    targetId: created.name,
    detail: owner ? `owner ${owner.email}` : 'no owner',
  })

  res.status(201).json({ team: created })
})

const distPath = path.resolve(process.cwd(), 'dist')
const indexPath = path.join(distPath, 'index.html')

if (process.env.NODE_ENV === 'production' && fs.existsSync(indexPath)) {
  app.use(express.static(distPath))
  app.use((req, res, next) => {
    if (req.path.startsWith('/api')) {
      next()
      return
    }

    res.sendFile(indexPath)
  })
}

const SCORE_REMINDER_INTERVAL_MS = 60_000
let scoreReminderRunning = false

/**
 * Once a match's kickoff + duration has passed without a score, notify every
 * account on both teams. `scoreReminderSentAt` dedupes across restarts.
 */
const sendMatchStartReminders = async () => {
  if (mongoose.connection.readyState !== 1) {
    return
  }

  try {
    const soon = await store.getMatchesStartingSoon()
    const soonIds: string[] = []
    for (const match of soon) {
      const accountIds = await store.getAccountIdsForTeams([match.homeTeam, match.awayTeam])
      if (accountIds.length > 0) {
        await store.createNotifications(accountIds, {
          type: 'match-starting-soon',
          title: 'Kickoff in 15 minutes',
          message: `${match.homeTeam} vs ${match.awayTeam} starts soon at ${match.venue}. Get your squad ready.`,
          relatedMatchId: match.id,
        })
      }
      soonIds.push(match.id)
    }
    if (soonIds.length > 0) {
      await store.markStartReminderSent(soonIds)
    }

    const starting = await store.getMatchesKickingOff()
    if (starting.length > 0) {
      const fanAccountIds = await store.getFanAccountIds()
      for (const match of starting) {
        if (fanAccountIds.length > 0) {
          await store.createNotifications(fanAccountIds, {
            type: 'match-starting',
            title: 'Match starting now',
            message: `${match.homeTeam} vs ${match.awayTeam} is kicking off at ${match.venue}.`,
            relatedMatchId: match.id,
          })
        }
      }
      await store.markKickoffNotified(starting.map((match) => match.id))
    }
  } catch (error) {
    console.error('Match start reminder job failed', error)
  }
}

const sendMatchResultNotifications = async () => {
  if (mongoose.connection.readyState !== 1) {
    return
  }

  try {
    const finished = await store.getMatchesWithFreshResult()
    if (finished.length === 0) {
      return
    }

    const fanAccountIds = await store.getFanAccountIds()
    for (const match of finished) {
      const accountIds = new Set<string>(fanAccountIds)
      for (const id of await store.getAccountIdsForTeams([match.homeTeam, match.awayTeam])) {
        accountIds.add(id)
      }

      if (accountIds.size > 0) {
        await store.createNotifications([...accountIds], {
          type: 'match-result',
          title: 'Full time',
          message: `${match.homeTeam} ${match.homeScore} - ${match.awayScore} ${match.awayTeam} at ${match.venue}.`,
          relatedMatchId: match.id,
        })
      }
    }

    await store.markResultNotified(finished.map((match) => match.id))
  } catch (error) {
    console.error('Match result notification job failed', error)
  }
}

const sendScoreReminders = async () => {
  if (mongoose.connection.readyState !== 1) {
    // Nothing to do until the database connection is back.
    return
  }

  if (scoreReminderRunning) {
    return
  }

  scoreReminderRunning = true
  try {
    const dueMatches = await store.getMatchesAwaitingScore()
    for (const match of dueMatches) {
      const accountIds = await store.getAccountIdsForTeams([match.homeTeam, match.awayTeam])

      if (accountIds.length > 0) {
        await store.createNotifications(accountIds, {
          type: 'match-score-reminder',
          title: 'Update the final score',
          message: `${match.homeTeam} vs ${match.awayTeam} has ended. Update the score and record the scorers and assists.`,
          relatedMatchId: match.id,
        })
      }

      await store.markScoreReminderSent([match.id])
    }
  } catch (error) {
    console.error('Score reminder job failed', error)
  } finally {
    scoreReminderRunning = false
  }
}

const archiveOldTournaments = async () => {
  try {
    const count = await store.archiveOldTournaments(
      new Date(Date.now() - 365 * 24 * 60 * 60 * 1000),
    )
    if (count > 0) {
      console.log(`[archive] moved ${count} finished tournament(s) older than a year into the archive`)
    }
  } catch (error) {
    console.error('[archive] tournament archive job failed:', error instanceof Error ? error.message : error)
  }
}

const startServer = async () => {
  let databaseError: string | null = null
  let failureLogged = false
  let retryDelayMs = 5_000
  let retryTimer: NodeJS.Timeout | null = null

  // Connection failures are handled by the retry loop below; keep the driver's
  // error event from becoming an unhandled EventEmitter error.
  mongoose.connection.on('error', () => undefined)

  // The Atlas IP allow-list can be fixed while the server is already running,
  // so keep retrying instead of requiring a restart. Backoff tops out at 60 s.
  const connect = async () => {
    try {
      await connectDatabase(mongoUri)
      retryDelayMs = 5_000
      if (databaseError) {
        console.log('MongoDB reconnected — API is live again.')
      }
      databaseError = null
      failureLogged = false
      void archiveOldTournaments()
    } catch (error) {
      databaseError = error instanceof Error ? error.message : String(error)
      if (!failureLogged) {
        // Keep listening so /api/health reports the problem instead of the dev proxy
        // failing with ECONNREFUSED (usually an Atlas IP allow-list issue).
        console.error('MongoDB connection failed:', databaseError)
        failureLogged = true
      }
      if (!retryTimer) {
        retryTimer = setTimeout(() => {
          retryTimer = null
          void connect()
        }, retryDelayMs)
        retryTimer.unref()
        retryDelayMs = Math.min(retryDelayMs * 2, 60_000)
      }
    }
  }

  await connect()

  const host = process.env.HOST?.trim() || undefined
  const onListening = () => {
    console.log(`Monolith backend running on http://${host ?? 'localhost'}:${port}`)
    if (databaseError) {
      console.warn('Database unavailable — retrying in the background until it connects.')
    } else {
      console.log('MongoDB connected')
    }
  }

  // Production sets HOST=127.0.0.1 so the API is only reachable through nginx.
  if (host) {
    app.listen(port, host, onListening)
  } else {
    app.listen(port, onListening)
  }

  void sendScoreReminders()
  void sendMatchStartReminders()
  void sendMatchResultNotifications()
  void archiveOldTournaments()
  setInterval(() => {
    void sendScoreReminders()
    void sendMatchStartReminders()
    void sendMatchResultNotifications()
    void archiveOldTournaments()
  }, SCORE_REMINDER_INTERVAL_MS)
}

startServer().catch((error) => {
  console.error('Failed to start monolith backend', error)
  process.exit(1)
})
