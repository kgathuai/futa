import crypto from 'node:crypto'
import mongoose, { Schema, type InferSchemaType } from 'mongoose'
import type { TeamLevel, TournamentItem, TournamentStatus } from '../src/types.ts'
import { getTournamentStatus } from '../src/lib/tournamentStatus.ts'
import { isIndividualSport } from '../src/lib/sports.ts'

// Sessions expire after 2 hours by default; override with SESSION_TTL_MINUTES.
const SESSION_TTL_MINUTES = Number(process.env.SESSION_TTL_MINUTES ?? 120)
const SESSION_TTL_MS =
  (Number.isFinite(SESSION_TTL_MINUTES) && SESSION_TTL_MINUTES > 0 ? SESSION_TTL_MINUTES : 120) *
  60 *
  1000

export interface AccountRecord {
  id: string
  name: string
  team: string
  county: string
  homeGround: string
  role: string
  sport: string
  sports?: string[]
  /** Email address, when the account registered with one. */
  email?: string
  /** Phone number (2547…), when the account registered with one. */
  phone?: string
  password: string
  avatar?: string
  emailVerified?: boolean
}

const SET_SPORTS = new Set(['Volleyball', 'Tennis', 'Paddle Tennis', 'Table Tennis'])

export interface TeamPayload {
  name: string
  manager?: string
  county: string
  homeGround: string
  phone?: string
  level?: TeamLevel
  bio?: string
  logoUrl?: string
}

export interface PlayerRecord {
  id: string
  team: string
  name: string
  number?: number
  position?: string
  createdAt?: string
}

export interface FriendlyRequestRecord {
  id: string
  requesterAccountId: string
  requesterName: string
  requesterTeam: string
  recipientAccountId?: string
  recipientTeam: string
  /** 'player' for individual challenges, 'team' for club-to-club friendlies. */
  opponentType?: 'team' | 'player'
  inviteToken?: string
  contact: string
  preferredDate: string
  preferredTime: string
  location: string
  note: string
  sport?: string
  /** Pool sports: the friendly is a race to this many racks. */
  raceTo?: number
  referee?: string
  refereeAccountId?: string
  refereeStatus?: 'pending' | 'accepted' | 'declined'
  refereeRespondedAt?: string | null
  report?: {
    homeScore: number
    awayScore: number
    notes?: string
    createdAt: string
  } | null
  status: 'pending' | 'accepted' | 'declined'
  createdAt: string
  respondedAt?: string | null
}

export interface TeamJoinRequestRecord {
  id: string
  teamName: string
  accountId: string
  accountName: string
  accountEmail: string
  requestedRole: string
  status: 'pending' | 'approved' | 'declined'
  createdAt: string
  respondedAt?: string | null
}

interface TeamDoc {
  _id: mongoose.Types.ObjectId
  name: string
  manager: string
  county: string
  homeGround: string
  phone?: string
  level: string
  bio: string
  logoUrl?: string
  ownerAccountId?: mongoose.Types.ObjectId
  inviteToken?: string
}

export interface NotificationRecord {
  id: string
  accountId: string
  type:
    | 'friendly-request'
    | 'friendly-accepted'
    | 'friendly-declined'
    | 'match-score-reminder'
    | 'comment-reply'
    | 'referee-booking'
    | 'match-starting-soon'
    | 'match-starting'
    | 'match-result'
    | 'match-created'
    | 'match-updated'
    | 'match-accepted'
    | 'match-declined'
    | 'team-join-request'
    | 'team-join-decision'
  title: string
  message: string
  relatedFriendlyRequestId?: string
  relatedMatchId?: string
  relatedTournamentId?: string
  read: boolean
  createdAt: string
}

export interface SessionRecord {
  token: string
  accountId: string
  createdAt: string
  expiresAt: string
}

export interface TournamentRecord extends TournamentItem {
  createdAt: string
  updatedAt?: string
}

const engagementSchema = new Schema(
  {
    likes: { type: Number, required: true },
    comments: { type: Number, required: true },
    rating: { type: Number, required: true },
    ratingCount: { type: Number, required: true },
  },
  { _id: false },
)

const goalSchema = new Schema(
  {
    id: { type: String, required: true },
    team: { type: String, required: true },
    scorer: { type: String, required: true },
    assist: { type: String, required: false },
  },
  { _id: false },
)

const lineupPlayerSchema = new Schema(
  {
    id: { type: String, required: false },
    name: { type: String, required: true },
    number: { type: Number, required: false },
    position: { type: String, required: false },
  },
  { _id: false },
)

const matchLineupSchema = new Schema(
  {
    team: { type: String, required: true },
    format: { type: Number, required: true },
    starters: { type: [lineupPlayerSchema], required: true, default: [] },
    substitutes: { type: [lineupPlayerSchema], required: true, default: [] },
    updatedAt: { type: String, required: false },
    updatedBy: { type: String, required: false },
  },
  { _id: false },
)

const matchSchema = new Schema(
  {
    id: { type: String, required: true, unique: true },
    homeTeam: { type: String, required: true },
    awayTeam: { type: String, required: true },
    venue: { type: String, required: true },
    kickoff: { type: String, required: true },
    durationMinutes: { type: Number, required: false },
    // Pool sports: the match is a race to this many racks instead of a timed game.
    raceTo: { type: Number, required: false },
    // Volleyball/tennis-family matches are decided over this many sets.
    sets: { type: Number, required: false },
    homeScore: { type: Number, required: false },
    awayScore: { type: Number, required: false },
    category: { type: String, required: true },
    sport: { type: String, required: true },
    createdByTeam: { type: String, required: false },
    createdByAccountId: { type: String, required: false },
    referee: { type: String, required: false, default: '' },
    // Sisi kwa sisi: the same club fielding two sides (Team A vs Team B).
    intraSquad: { type: Boolean, required: false, default: false },
    likedByAccountIds: { type: [String], required: true, default: [] },
    ratedByAccountIds: { type: [String], required: true, default: [] },
    status: { type: String, required: true },
    comments: [{ type: Schema.Types.Mixed, required: true }],
    goals: { type: [goalSchema], required: true, default: [] },
    // Live match timeline: goals, cards and substitutions with a minute.
    events: { type: [Schema.Types.Mixed], required: false, default: [] },
    // Pre-match team sheets (one per team): 7-a-side or 11-a-side plus subs.
    lineups: { type: [matchLineupSchema], required: false, default: [] },
    scoreReminderSentAt: { type: Date, required: false },
    startReminderSentAt: { type: Date, required: false },
    kickoffNotifiedAt: { type: Date, required: false },
    resultNotifiedAt: { type: Date, required: false },
    engagement: { type: engagementSchema, required: true },
    tournamentId: { type: String, required: false },
    round: { type: Number, required: false },
  },
  { versionKey: false },
)

const resultSchema = new Schema(
  {
    id: { type: String, required: true, unique: true },
    homeTeam: { type: String, required: true },
    awayTeam: { type: String, required: true },
    homeScore: { type: Number, required: true },
    awayScore: { type: Number, required: true },
    venue: { type: String, required: true },
    playedOn: { type: String, required: true },
    reportedBy: { type: String, required: true },
    engagement: { type: engagementSchema, required: true },
  },
  { versionKey: false },
)

const tournamentSchema = new Schema(
  {
    id: { type: String, required: true, unique: true },
    sport: { type: String, required: true },
    format: { type: String, required: true },
    name: { type: String, required: true },
    period: { type: String, required: true },
    startDate: { type: String, required: false },
    endDate: { type: String, required: false },
    venue: { type: String, required: true },
    status: { type: String, required: true },
    // 'open' = any team may register up to maxTeams; 'closed' = owner defines the roster.
    type: { type: String, required: false, default: 'open' },
    ownerTeam: { type: String, required: false },
    registeredTeams: { type: [String], required: true, default: [] },
    maxTeams: { type: Number, required: false },
    // Entry fee per team in KES; 0 means free to enter.
    entryFee: { type: Number, required: false, default: 0 },
    // Availability confirmations keyed by team name.
    teamConfirmations: { type: Schema.Types.Mixed, required: false, default: {} },
    // Organiser-defined prize money by finishing position and award categories.
    prizes: { type: [Schema.Types.Mixed], required: false, default: [] },
    awards: { type: [Schema.Types.Mixed], required: false, default: [] },
    // Finished tournaments older than a year move to the season archive.
    archivedAt: { type: String, required: false },
  },
  { versionKey: false, timestamps: true },
)

const teamSchema = new Schema(
  {
    name: { type: String, required: true },
    manager: { type: String, required: true },
    county: { type: String, required: true },
    homeGround: { type: String, required: true },
    phone: { type: String, required: false, default: '' },
    level: { type: String, required: true, default: 'Amateur' },
    bio: { type: String, required: false, default: '' },
    logoUrl: { type: String, required: false },
    ownerAccountId: { type: Schema.Types.ObjectId, required: false, ref: 'Account' },
    // Stable share link for inviting players and fans to this team.
    inviteToken: { type: String, required: false, unique: true, sparse: true },
  },
  { versionKey: false, timestamps: true },
)

const playerSchema = new Schema(
  {
    id: { type: String, required: true, unique: true },
    team: { type: String, required: true },
    name: { type: String, required: true },
    number: { type: Number, required: false },
    position: { type: String, required: false, default: '' },
    createdAt: { type: Date, required: true, default: Date.now },
  },
  { versionKey: false },
)
playerSchema.index({ team: 1, name: 1 })

// Someone asking to join a club from its share link. A team manager approves
// the request and picks the role the account gets.
const teamJoinRequestSchema = new Schema(
  {
    id: { type: String, required: true, unique: true },
    teamName: { type: String, required: true },
    accountId: { type: Schema.Types.ObjectId, required: true, ref: 'Account' },
    accountName: { type: String, required: true },
    accountEmail: { type: String, required: true },
    requestedRole: { type: String, required: true, default: 'player' },
    status: { type: String, required: true, default: 'pending' },
    createdAt: { type: Date, required: true, default: Date.now },
    respondedAt: { type: String, required: false },
  },
  { versionKey: false },
)
teamJoinRequestSchema.index({ teamName: 1, status: 1 })
teamJoinRequestSchema.index({ accountId: 1, status: 1 })

// Lightweight team members added from a share link: only a name, contact and
// role — no account yet. When they register with that contact, the invite is
// claimed automatically and their account joins the club.
const teamMemberInviteSchema = new Schema(
  {
    id: { type: String, required: true, unique: true },
    teamName: { type: String, required: true },
    name: { type: String, required: true },
    contact: { type: String, required: true },
    role: { type: String, required: true, default: 'player' },
    createdAt: { type: Date, required: true, default: Date.now },
    linkedAccountId: { type: Schema.Types.ObjectId, required: false, ref: 'Account' },
  },
  { versionKey: false },
)
teamMemberInviteSchema.index({ teamName: 1, contact: 1 })
teamMemberInviteSchema.index({ contact: 1 })

const auditLogSchema = new Schema(
  {
    id: { type: String, required: true, unique: true },
    actorId: { type: String, required: false, default: '' },
    actorName: { type: String, required: false, default: '' },
    action: { type: String, required: true },
    targetType: { type: String, required: false, default: '' },
    targetId: { type: String, required: false, default: '' },
    detail: { type: String, required: false, default: '' },
    createdAt: { type: Date, required: true, default: Date.now },
  },
  { versionKey: false },
)
auditLogSchema.index({ createdAt: -1 })

const contentReportSchema = new Schema(
  {
    id: { type: String, required: true, unique: true },
    reporterAccountId: { type: String, required: false, default: '' },
    reporterName: { type: String, required: false, default: '' },
    matchId: { type: String, required: false, default: '' },
    commentId: { type: String, required: false, default: '' },
    reason: { type: String, required: true },
    status: { type: String, required: true, default: 'open' },
    createdAt: { type: Date, required: true, default: Date.now },
    resolvedAt: { type: Date, required: false },
  },
  { versionKey: false },
)
contentReportSchema.index({ status: 1, createdAt: -1 })

const paymentSchema = new Schema(
  {
    id: { type: String, required: true, unique: true },
    tournamentId: { type: String, required: true },
    team: { type: String, required: true },
    accountId: { type: Schema.Types.ObjectId, required: false, ref: 'Account' },
    amount: { type: Number, required: true },
    phone: { type: String, required: false, default: '' },
    status: { type: String, required: true, default: 'pending' },
    provider: { type: String, required: true, default: 'mpesa' },
    reference: { type: String, required: false, default: '' },
    receipt: { type: String, required: false, default: '' },
    notes: { type: String, required: false, default: '' },
    createdAt: { type: Date, required: true, default: Date.now },
    paidAt: { type: Date, required: false },
  },
  { versionKey: false },
)
paymentSchema.index({ tournamentId: 1, team: 1 })
paymentSchema.index({ status: 1, createdAt: -1 })

const rescheduleSchema = new Schema(
  {
    id: { type: String, required: true, unique: true },
    matchId: { type: String, required: true },
    requestedBy: { type: String, required: true },
    requestedByAccountId: { type: String, required: false },
    currentKickoff: { type: String, required: true },
    newKickoff: { type: String, required: true },
    reason: { type: String, required: false, default: '' },
    status: { type: String, required: true, default: 'pending' },
    createdAt: { type: Date, required: true, default: Date.now },
  },
  { versionKey: false },
)
rescheduleSchema.index({ matchId: 1, status: 1 })

const followSchema = new Schema(
  {
    id: { type: String, required: true, unique: true },
    accountId: { type: Schema.Types.ObjectId, required: true, ref: 'Account' },
    team: { type: String, required: true },
    createdAt: { type: Date, required: true, default: Date.now },
  },
  { versionKey: false },
)
followSchema.index({ accountId: 1, team: 1 }, { unique: true })

const accountSchema = new Schema(
  {
    name: { type: String, required: true },
    // Referees are not attached to a team, so this may be empty.
    team: { type: String, required: false, default: '' },
    county: { type: String, required: false, default: '' },
    homeGround: { type: String, required: false, default: '' },
    role: { type: String, required: true },
    sport: { type: String, required: true },
    // Extra sports this account plays, on top of their primary sport.
    sports: { type: [String], required: false, default: [] },
    // Accounts sign up with an email or a phone number, so both are optional
    // individually but unique when present.
    email: { type: String, required: false, unique: true, sparse: true },
    phone: { type: String, required: false, unique: true, sparse: true },
    password: { type: String, required: true },
    // Data URL or remote URL for the account profile picture.
    avatar: { type: String, required: false, default: '' },
    // Accounts created before verification existed are treated as verified.
    emailVerified: { type: Boolean, required: false, default: false },
  },
  { versionKey: false, timestamps: true },
)

const sessionSchema = new Schema(
  {
    token: { type: String, required: true, unique: true },
    accountId: { type: Schema.Types.ObjectId, required: true, ref: 'Account' },
    createdAt: { type: Date, required: true, default: Date.now },
    expiresAt: { type: Date, required: true },
  },
  { versionKey: false },
)

// MongoDB removes expired sessions automatically (the read path also enforces expiry).
sessionSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 })


const friendlyRequestSchema = new Schema(
  {
    id: { type: String, required: true, unique: true },
    requesterAccountId: { type: Schema.Types.ObjectId, required: true, ref: 'Account' },
    requesterName: { type: String, required: true },
    requesterTeam: { type: String, required: true },
    // Empty when the opponent was invited by link (not registered yet).
    recipientAccountId: { type: Schema.Types.ObjectId, required: false, ref: 'Account' },
    recipientTeam: { type: String, required: true },
    // Shareable invite token for unregistered opponents.
    inviteToken: { type: String, required: false, unique: true, sparse: true },
    contact: { type: String, required: true },
    preferredDate: { type: String, required: true },
    preferredTime: { type: String, required: true },
    location: { type: String, required: true },
    note: { type: String, required: true },
    referee: { type: String, required: false },
    sport: { type: String, required: false, default: 'Football' },
    // Pool sports: the friendly is a race to this many racks.
    raceTo: { type: Number, required: false },
    refereeAccountId: { type: Schema.Types.ObjectId, required: false, ref: 'Account' },
    opponentType: { type: String, required: false, default: 'team' },
    refereeStatus: { type: String, required: false, default: 'pending' },
    refereeRespondedAt: { type: String, required: false },
    report: {
      type: new Schema(
        {
          homeScore: { type: Number, required: true },
          awayScore: { type: Number, required: true },
          notes: { type: String, required: false, default: '' },
          createdAt: { type: String, required: true },
        },
        { versionKey: false, _id: false },
      ),
      required: false,
      default: null,
    },
    status: { type: String, required: true, default: 'pending' },
    respondedAt: { type: String, required: false },
  },
  { versionKey: false, timestamps: true },
)

const authTokenSchema = new Schema(
  {
    token: { type: String, required: true, unique: true },
    accountId: { type: Schema.Types.ObjectId, required: true, ref: 'Account' },
    type: { type: String, required: true },
    expiresAt: { type: Date, required: true },
    usedAt: { type: Date, required: false },
  },
  { versionKey: false },
)
authTokenSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 })

const notificationSchema = new Schema(
  {
    id: { type: String, required: true, unique: true },
    accountId: { type: Schema.Types.ObjectId, required: true, ref: 'Account' },
    type: { type: String, required: true },
    title: { type: String, required: true },
    message: { type: String, required: true },
    relatedFriendlyRequestId: { type: String, required: false },
    relatedMatchId: { type: String, required: false },
    relatedTournamentId: { type: String, required: false },
    read: { type: Boolean, required: true, default: false },
    createdAt: { type: Date, required: true, default: Date.now },
  },
  { versionKey: false },
)

// Indexes for the hot read paths (match feeds, tournament fixtures, dashboards).
matchSchema.index({ kickoff: 1 })
matchSchema.index({ createdByTeam: 1, kickoff: 1 })
matchSchema.index({ tournamentId: 1, round: 1, kickoff: 1 })
matchSchema.index({ homeTeam: 1 })
matchSchema.index({ awayTeam: 1 })
resultSchema.index({ playedOn: -1 })
tournamentSchema.index({ createdAt: -1 })
teamSchema.index({ ownerAccountId: 1 })
teamSchema.index({ name: 1 })
friendlyRequestSchema.index({ createdAt: -1 })
friendlyRequestSchema.index({ recipientAccountId: 1, status: 1 })
notificationSchema.index({ accountId: 1, createdAt: -1 })

const MatchModel = mongoose.models.Match || mongoose.model('Match', matchSchema)
const ResultModel = mongoose.models.Result || mongoose.model('Result', resultSchema)
const TournamentModel = mongoose.models.Tournament || mongoose.model('Tournament', tournamentSchema)
const TeamModel = mongoose.models.Team || mongoose.model('Team', teamSchema)
const AccountModel = mongoose.models.Account || mongoose.model('Account', accountSchema)
const SessionModel = mongoose.models.Session || mongoose.model('Session', sessionSchema)
const FriendlyRequestModel = mongoose.models.FriendlyRequest || mongoose.model('FriendlyRequest', friendlyRequestSchema)
const NotificationModel = mongoose.models.Notification || mongoose.model('Notification', notificationSchema)
const AuthTokenModel = mongoose.models.AuthToken || mongoose.model('AuthToken', authTokenSchema)
const PlayerModel = mongoose.models.Player || mongoose.model('Player', playerSchema)
const TeamJoinRequestModel =
  mongoose.models.TeamJoinRequest || mongoose.model('TeamJoinRequest', teamJoinRequestSchema)
const TeamMemberInviteModel =
  mongoose.models.TeamMemberInvite || mongoose.model('TeamMemberInvite', teamMemberInviteSchema)
const FollowModel = mongoose.models.Follow || mongoose.model('Follow', followSchema)
const RescheduleModel = mongoose.models.Reschedule || mongoose.model('Reschedule', rescheduleSchema)
const AuditLogModel = mongoose.models.AuditLog || mongoose.model('AuditLog', auditLogSchema)
const ContentReportModel = mongoose.models.ContentReport || mongoose.model('ContentReport', contentReportSchema)
const PaymentModel = mongoose.models.Payment || mongoose.model('Payment', paymentSchema)

type AccountDoc = InferSchemaType<typeof accountSchema> & { _id: mongoose.Types.ObjectId }

type SessionDoc = InferSchemaType<typeof sessionSchema> & { accountId: mongoose.Types.ObjectId }

const toPublicAccount = (account: AccountDoc): AccountRecord => ({
  id: account._id.toString(),
  name: account.name,
  team: account.team ?? '',
  county: account.county ?? '',
  homeGround: account.homeGround ?? '',
  role: account.role,
  sport: account.sport,
  sports: account.sports ?? [],
  email: account.email ?? '',
  phone: account.phone ?? '',
  password: account.password,
  avatar: account.avatar ?? '',
  // Missing on legacy documents → treat as verified so nobody is locked out.
  emailVerified: account.emailVerified !== false,
})

type AccountSummaryDoc = {
  _id: mongoose.Types.ObjectId
  name: string
  team: string
  role: string
  sport: string
  email: string
  createdAt?: Date
}

const toAdminAccount = (account: AccountSummaryDoc) => ({
  id: account._id.toString(),
  name: account.name,
  team: account.team,
  role: account.role,
  sport: account.sport,
  email: account.email,
  createdAt: account.createdAt ? new Date(account.createdAt).toISOString() : null,
})

interface StoredCommentReply {
  id: string
  text: string
  authorName: string
  authorAccountId: string | undefined
  likes: number
  likedByAccountIds: string[]
  createdAt: string
}

interface StoredComment {
  id: string
  text: string
  authorName: string
  authorAccountId: string | undefined
  likes: number
  likedByAccountIds: string[]
  createdAt: string
  replies: StoredCommentReply[]
}

const normalizeStoredComments = (input: unknown): StoredComment[] => {
  if (!Array.isArray(input)) {
    return []
  }

  return input
    .map((entry, index) => {
      if (typeof entry === 'string') {
        const text = entry.trim()
        if (!text || text === 'Match announced.') {
          return null
        }

        const splitIndex = text.indexOf(':')
        const authorName = splitIndex > 0 ? text.slice(0, splitIndex).trim() : 'Unknown'
        const commentText = splitIndex > 0 ? text.slice(splitIndex + 1).trim() : text

        return {
          id: `legacy-${index + 1}`,
          text: commentText,
          authorName: authorName || 'Unknown',
          authorAccountId: undefined,
          likes: 0,
          likedByAccountIds: [],
          createdAt: new Date(0).toISOString(),
          replies: [],
        } satisfies StoredComment
      }

      if (!entry || typeof entry !== 'object') {
        return null
      }

      const raw = entry as {
        id?: unknown
        text?: unknown
        authorName?: unknown
        authorAccountId?: unknown
        likes?: unknown
        likedByAccountIds?: unknown
        createdAt?: unknown
        replies?: unknown
      }

      const text = typeof raw.text === 'string' ? raw.text.trim() : ''
      if (!text) {
        return null
      }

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
                authorAccountId?: unknown
                likes?: unknown
                likedByAccountIds?: unknown
                createdAt?: unknown
              }

              const replyText = typeof rawReply.text === 'string' ? rawReply.text.trim() : ''
              if (!replyText) {
                return null
              }

              return {
                id: typeof rawReply.id === 'string' && rawReply.id.trim() ? rawReply.id : `reply-${index + 1}-${replyIndex + 1}`,
                text: replyText,
                authorName:
                  typeof rawReply.authorName === 'string' && rawReply.authorName.trim()
                    ? rawReply.authorName.trim()
                    : 'Unknown',
                authorAccountId:
                  typeof rawReply.authorAccountId === 'string' && rawReply.authorAccountId.trim()
                    ? rawReply.authorAccountId.trim()
                    : undefined,
                likes: Number.isFinite(rawReply.likes as number) ? Math.max(0, Number(rawReply.likes)) : 0,
                likedByAccountIds: Array.isArray(rawReply.likedByAccountIds)
                  ? rawReply.likedByAccountIds.filter((v): v is string => typeof v === 'string' && v.trim().length > 0)
                  : [],
                createdAt:
                  typeof rawReply.createdAt === 'string' && rawReply.createdAt.trim()
                    ? rawReply.createdAt
                    : new Date(0).toISOString(),
              } satisfies StoredCommentReply
            })
            .filter((reply): reply is StoredCommentReply => reply !== null)
        : []

      return {
        id: typeof raw.id === 'string' && raw.id.trim() ? raw.id : `comment-${index + 1}`,
        text,
        authorName: typeof raw.authorName === 'string' && raw.authorName.trim() ? raw.authorName.trim() : 'Unknown',
        authorAccountId:
          typeof raw.authorAccountId === 'string' && raw.authorAccountId.trim() ? raw.authorAccountId.trim() : undefined,
        likes: Number.isFinite(raw.likes as number) ? Math.max(0, Number(raw.likes)) : 0,
        likedByAccountIds: Array.isArray(raw.likedByAccountIds)
          ? raw.likedByAccountIds.filter((v): v is string => typeof v === 'string' && v.trim().length > 0)
          : [],
        createdAt: typeof raw.createdAt === 'string' && raw.createdAt.trim() ? raw.createdAt : new Date(0).toISOString(),
        replies,
      } satisfies StoredComment
    })
    .filter((comment): comment is StoredComment => comment !== null)
}

const escapeRegExp = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

const makeEntityId = () => `${Date.now()}-${Math.floor(Math.random() * 10_000)}`

const PASSWORD_HASH_PREFIX = 'scrypt'
const PASSWORD_SALT_BYTES = 16
const PASSWORD_KEY_BYTES = 64

const hashPassword = (password: string) => {
  const salt = crypto.randomBytes(PASSWORD_SALT_BYTES)
  const derived = crypto.scryptSync(password, salt, PASSWORD_KEY_BYTES)
  return `${PASSWORD_HASH_PREFIX}$${salt.toString('hex')}$${derived.toString('hex')}`
}

const isHashedPassword = (value: string) => value.startsWith(`${PASSWORD_HASH_PREFIX}$`)

const verifyPassword = (stored: string, candidate: string) => {
  // Legacy accounts were stored in plain text; keep them working and upgrade on next login.
  if (!isHashedPassword(stored)) {
    return stored === candidate
  }

  const [, saltHex, hashHex] = stored.split('$')
  if (!saltHex || !hashHex) {
    return false
  }

  const expected = Buffer.from(hashHex, 'hex')
  if (expected.length === 0) {
    return false
  }

  const derived = crypto.scryptSync(candidate, Buffer.from(saltHex, 'hex'), expected.length)
  return crypto.timingSafeEqual(derived, expected)
}

const buildKickoffIso = (date: string, time: string) => {
  const safeDate = date.trim()
  const safeTime = time.trim()
  const normalizedTime = safeTime.length === 5 ? `${safeTime}:00` : safeTime
  const kickoff = new Date(`${safeDate}T${normalizedTime}`)

  if (Number.isNaN(kickoff.getTime())) {
    return `${safeDate} ${safeTime}`
  }

  return kickoff.toISOString()
}

// Friendly notifications should read like an invitation, not a database row.
const formatFriendlySlot = (date: string, time: string) => {
  const parsed = new Date(`${date.trim()}T${(time.trim() || '00:00').slice(0, 5)}`)
  if (Number.isNaN(parsed.getTime())) {
    return `${date} at ${time}`
  }

  return parsed.toLocaleString('en-GB', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
}

const makeInviteToken = () => crypto.randomBytes(24).toString('base64url')

const BOOKING_WINDOW_MS = 2 * 60 * 60 * 1000

/**
 * A team/player can only be in one friendly around a given kickoff. Returns a
 * human-readable reason when either side is already booked (match or pending /
 * accepted friendly request), or null when the slot is free.
 */
const findBookingConflict = async ({
  teamNames,
  kickoffIso,
  excludeMatchId,
  excludeRequestId,
}: {
  teamNames: string[]
  kickoffIso: string
  excludeMatchId?: string
  excludeRequestId?: string
}): Promise<string | null> => {
  const names = [...new Set(teamNames.map((name) => name.trim()).filter(Boolean))]
  const target = new Date(kickoffIso).getTime()
  if (names.length === 0 || !Number.isFinite(target)) {
    return null
  }

  const patterns = names.map((name) => new RegExp(`^${escapeRegExp(name)}$`, 'i'))

  const matches = await MatchModel.find({
    status: { $ne: 'postponed' },
    $or: [{ homeTeam: { $in: patterns } }, { awayTeam: { $in: patterns } }],
  }).lean<Array<{ id: string; homeTeam: string; awayTeam: string; kickoff: string }>>()

  for (const match of matches) {
    if (excludeMatchId && match.id === excludeMatchId) {
      continue
    }
    const time = new Date(match.kickoff).getTime()
    if (Number.isFinite(time) && Math.abs(time - target) < BOOKING_WINDOW_MS) {
      return `${match.homeTeam} vs ${match.awayTeam} is already booked around that time.`
    }
  }

  const requests = await FriendlyRequestModel.find({
    status: { $in: ['pending', 'accepted'] },
    $or: [{ requesterTeam: { $in: patterns } }, { recipientTeam: { $in: patterns } }],
  }).lean<FriendlyRequestRecord[]>()

  for (const request of requests) {
    if (excludeRequestId && request.id === excludeRequestId) {
      continue
    }
    const time = new Date(buildKickoffIso(request.preferredDate, request.preferredTime)).getTime()
    if (Number.isFinite(time) && Math.abs(time - target) < BOOKING_WINDOW_MS) {
      return `${request.requesterTeam} vs ${request.recipientTeam} already has a friendly request around that time.`
    }
  }

  return null
}

// Friendly requests for teams may only be received by a team's management, so
// "captain", "TM" or "coach" of the invited club.
const managementRoles = ['tm', 'coach', 'captain', 'admin', 'superadmin']

const isManagementRole = (role?: string) => managementRoles.includes((role ?? '').trim().toLowerCase())

const findTeamManagementAccounts = async (teamName: string) => {
  const name = teamName.trim()
  if (!name) {
    return []
  }

  return AccountModel.find({
    team: new RegExp(`^${escapeRegExp(name)}$`, 'i'),
    role: { $in: managementRoles.map((role) => new RegExp(`^${role}$`, 'i')) },
  }).lean<AccountDoc[]>()
}

const findTeamManagementAccountId = async (teamName: string) => {
  const accounts = await findTeamManagementAccounts(teamName)
  if (accounts.length === 0) {
    return null
  }

  // Prefer the account that registered the club, then any manager.
  const team = await TeamModel.findOne({ name: teamName.trim() }).lean<{ ownerAccountId?: mongoose.Types.ObjectId } | null>()
  const ownerId = team?.ownerAccountId?.toString()
  const owner = ownerId ? accounts.find((account) => account._id.toString() === ownerId) : undefined
  return (owner ?? accounts[0])._id.toString()
}

/**
 * A request can be answered by the account it was addressed to, or — for club
 * requests — by any captain, TM or coach of the invited club.
 */
const canRespondToFriendlyRequest = async (request: FriendlyRequestRecord, accountId: string) => {
  if (request.recipientAccountId?.toString() === accountId) {
    return true
  }
  if ((request.opponentType ?? 'team') === 'player') {
    return false
  }

  const account = await AccountModel.findById(accountId).lean<AccountDoc | null>()
  if (!account || !isManagementRole(account.role)) {
    return false
  }

  return (account.team ?? '').trim().toLowerCase() === request.recipientTeam.trim().toLowerCase()
}

const createNotification = async (payload: {
  accountId: string
  type: NotificationRecord['type']
  title: string
  message: string
  relatedFriendlyRequestId?: string
  relatedMatchId?: string
  relatedTournamentId?: string
}) => {
  return NotificationModel.create({
    id: makeEntityId(),
    accountId: payload.accountId,
    type: payload.type,
    title: payload.title,
    message: payload.message,
    relatedFriendlyRequestId: payload.relatedFriendlyRequestId,
    relatedMatchId: payload.relatedMatchId,
    relatedTournamentId: payload.relatedTournamentId,
    read: false,
    createdAt: new Date(),
  })
}

let isConnected = false

/**
 * Accounts may sign up with an email OR a phone number, so both columns need a
 * sparse unique index. Older databases still have a non-sparse email index,
 * which lets only one email-less account exist — repair it on boot.
 */
const ensureAccountContactIndexes = async () => {
  try {
    const indexes = await AccountModel.collection.indexes()
    const emailIndex = indexes.find((index) => index.name === 'email_1')
    if (emailIndex && !emailIndex.sparse) {
      await AccountModel.collection.dropIndex('email_1')
      await AccountModel.collection.createIndex(
        { email: 1 },
        { unique: true, sparse: true, name: 'email_1' },
      )
      console.log('[db] rebuilt accounts email index as sparse unique')
    }
  } catch (error) {
    console.warn('[db] could not verify the accounts email index:', error instanceof Error ? error.message : error)
  }
}

// One team can have one owner document. If an account's `team` field drifts
// from the club it owns (legacy data, manual edits), sync it back so manager
// tools like Members & invites resolve the same club as the team profile.
const repairAccountTeamLinks = async () => {
  try {
    const teams = await TeamModel.find({ ownerAccountId: { $exists: true, $ne: '' } })
      .sort({ updatedAt: -1 })
      .lean<TeamDoc[]>()
    const seenOwners = new Set<string>()
    let fixed = 0
    for (const team of teams) {
      const ownerId = String(team.ownerAccountId ?? '')
      if (!ownerId || seenOwners.has(ownerId)) {
        continue
      }
      seenOwners.add(ownerId)
      if (!mongoose.isValidObjectId(ownerId)) {
        continue
      }
      const account = await AccountModel.findById(ownerId).lean<AccountDoc | null>()
      if (!account) {
        continue
      }
      if (String(account.team ?? '').trim().toLowerCase() === team.name.trim().toLowerCase()) {
        continue
      }
      await AccountModel.updateOne(
        { _id: account._id },
        {
          $set: {
            team: team.name,
            county: team.county,
            homeGround: team.homeGround,
          },
        },
      )
      fixed += 1
    }
    if (fixed > 0) {
      console.log(`[db] synced ${fixed} account team link(s) to their owned club`)
    }
  } catch (error) {
    console.warn('[db] could not repair account team links:', error instanceof Error ? error.message : error)
  }
}

export const connectDatabase = async (mongoUri: string) => {
  if (isConnected) {
    return
  }

  // Fail fast so a bad IP allow-list surfaces in seconds, not after 30s.
  await mongoose.connect(mongoUri, { serverSelectionTimeoutMS: 8000 })
  isConnected = true
  await ensureAccountContactIndexes()
  await repairAccountTeamLinks()
}

const createMatchFromFriendlyRequest = async (request: FriendlyRequestRecord, ownerAccountId: string) =>
  MatchModel.create({
    id: makeEntityId(),
    homeTeam: request.requesterTeam,
    awayTeam: request.recipientTeam,
    venue: request.location,
    kickoff: buildKickoffIso(request.preferredDate, request.preferredTime),
    durationMinutes: 90,
    raceTo: request.raceTo ?? (request.sport === 'Pool Table' ? 5 : undefined),
    sets: SET_SPORTS.has(request.sport?.trim() || 'Football') ? 3 : undefined,
    category: 'Friendly',
    sport: request.sport?.trim() || 'Football',
    createdByTeam: request.recipientTeam,
    createdByAccountId: ownerAccountId,
    status: 'scheduled',
    comments: [],
    engagement: { likes: 0, comments: 0, rating: 0, ratingCount: 0 },
  })

export const store = {
  createPayment: async (payload: {
    tournamentId: string
    team: string
    accountId?: string
    amount: number
    phone?: string
    reference?: string
  }) => {
    const payment = await PaymentModel.create({
      id: makeEntityId(),
      tournamentId: payload.tournamentId,
      team: payload.team.trim(),
      accountId: mongoose.isValidObjectId(payload.accountId ?? '') ? payload.accountId : undefined,
      amount: payload.amount,
      phone: payload.phone?.trim() ?? '',
      status: 'pending',
      provider: 'mpesa',
      reference: payload.reference ?? '',
    })

    return payment.toObject()
  },
  updatePaymentReference: async (paymentId: string, reference: string) => {
    return PaymentModel.findOneAndUpdate(
      { id: paymentId },
      { $set: { reference } },
      { returnDocument: 'after' },
    ).lean()
  },
  markPaymentPaid: async (paymentId: string, receipt?: string, notes?: string) => {
    const payment = await PaymentModel.findOneAndUpdate(
      { id: paymentId },
      {
        $set: {
          status: 'paid',
          paidAt: new Date(),
          receipt: receipt?.trim() ?? '',
          notes: notes?.trim() ?? '',
        },
      },
      { returnDocument: 'after' },
    ).lean()

    return payment
  },
  markPaymentPaidByReference: async (reference: string, receipt?: string) => {
    return PaymentModel.findOneAndUpdate(
      { reference },
      { $set: { status: 'paid', paidAt: new Date(), receipt: receipt?.trim() ?? '' } },
      { returnDocument: 'after' },
    ).lean()
  },
  markPaymentFailedByReference: async (reference: string, notes?: string) => {
    return PaymentModel.findOneAndUpdate(
      { reference },
      { $set: { status: 'failed', notes: notes?.trim() ?? '' } },
      { returnDocument: 'after' },
    ).lean()
  },
  replaceRegisteredTeams: async (tournamentId: string, teams: string[]) => {
    return TournamentModel.findOneAndUpdate(
      { id: tournamentId },
      { $set: { registeredTeams: teams } },
      { returnDocument: 'after' },
    ).lean()
  },
  archiveOldTournaments: async (cutoff: Date) => {
    const cutoffTime = cutoff.getTime()
    const candidates = await TournamentModel.find({
      status: 'finished',
      archivedAt: { $exists: false },
    }).lean<
      Array<{ id: string; startDate?: string; endDate?: string; createdAt?: Date | string }>
    >()

    const ids: string[] = []
    for (const tournament of candidates) {
      const reference = tournament.endDate || tournament.startDate || tournament.createdAt
      const parsed = reference ? new Date(reference).getTime() : Number.NaN
      if (Number.isFinite(parsed) && parsed < cutoffTime) {
        ids.push(tournament.id)
      }
    }

    if (ids.length > 0) {
      await TournamentModel.updateMany(
        { id: { $in: ids } },
        { $set: { archivedAt: new Date().toISOString() } },
      )
    }

    return ids.length
  },
  updateTournament: async (
    tournamentId: string,
    patch: {
      name?: string
      venue?: string
      period?: string
      startDate?: string
      endDate?: string
      status?: string
      maxTeams?: number
      entryFee?: number
      type?: string
      prizes?: Array<{ position: number; amount: number; label?: string }>
      awards?: Array<{
        id: string
        title: string
        category: 'team' | 'player'
        team?: string
        player?: string
      }>
    },
  ) => {
    const update: Record<string, unknown> = {}
    if (patch.name?.trim()) update.name = patch.name.trim()
    if (patch.venue?.trim()) update.venue = patch.venue.trim()
    if (patch.period?.trim()) update.period = patch.period.trim()
    if (patch.startDate) update.startDate = patch.startDate
    if (patch.endDate) update.endDate = patch.endDate
    if (patch.status?.trim()) update.status = patch.status.trim()
    if (Number.isFinite(patch.maxTeams)) update.maxTeams = Number(patch.maxTeams)
    if (Number.isFinite(patch.entryFee)) update.entryFee = Math.max(0, Number(patch.entryFee))
    if (patch.type === 'open' || patch.type === 'closed') update.type = patch.type
    if (Array.isArray(patch.prizes)) update.prizes = patch.prizes
    if (Array.isArray(patch.awards)) update.awards = patch.awards

    if (Object.keys(update).length === 0) {
      return null
    }

    return TournamentModel.findOneAndUpdate(
      { id: tournamentId },
      { $set: update },
      { returnDocument: 'after' },
    ).lean()
  },
  setTeamConfirmation: async (tournamentId: string, teamName: string, status: 'accepted' | 'declined') => {
    const tournament = await TournamentModel.findOne({ id: tournamentId }).lean<{
      registeredTeams?: string[]
      teamConfirmations?: Record<string, string>
      ownerTeam?: string
      name: string
    } | null>()

    if (!tournament) {
      return null
    }

    const confirmations = { ...(tournament.teamConfirmations ?? {}), [teamName]: status }
    await TournamentModel.updateOne({ id: tournamentId }, { $set: { teamConfirmations: confirmations } })

    const ownerAccountId = tournament.ownerTeam ? await store.getAccountIdForTeam(tournament.ownerTeam) : null
    if (ownerAccountId) {
      await createNotification({
        accountId: ownerAccountId,
        type: 'friendly-accepted',
        title: status === 'accepted' ? 'Team confirmed' : 'Team unavailable',
        message: `${teamName} ${status === 'accepted' ? 'confirmed they will take part in' : 'cannot take part in'} ${tournament.name}.`,
      })
    }

    return { ...tournament, teamConfirmations: confirmations }
  },
  notifyTournamentTeams: async (tournamentId: string, teams: string[]) => {
    const tournament = await TournamentModel.findOne({ id: tournamentId }).lean<{ name: string } | null>()
    if (!tournament || teams.length === 0) {
      return
    }

    for (const teamName of teams) {
      const accountId = await store.getAccountIdForTeam(teamName)
      if (!accountId) {
        continue
      }
      await createNotification({
        accountId,
        type: 'friendly-request',
        title: 'Confirm your availability',
        message: `You have been added to ${tournament.name}. Confirm whether ${teamName} can take part.`,
        relatedTournamentId: tournamentId,
      })
    }
  },
  getTournamentById: async (tournamentId: string) => {
    if (!tournamentId) {
      return null
    }
    return TournamentModel.findOne({ id: tournamentId }).lean()
  },
  markPaymentFailed: async (paymentId: string, notes?: string) => {
    return PaymentModel.findOneAndUpdate(
      { id: paymentId },
      { $set: { status: 'failed', notes: notes?.trim() ?? '' } },
      { returnDocument: 'after' },
    ).lean()
  },
  getPaymentsForTournament: async (tournamentId: string) => {
    return PaymentModel.find({ tournamentId }).sort({ createdAt: -1 }).lean()
  },
  getPaymentsForTeamAccount: async (accountId: string) => {
    if (!mongoose.isValidObjectId(accountId)) {
      return []
    }
    return PaymentModel.find({ accountId }).sort({ createdAt: -1 }).lean()
  },
  getPaidRegistration: async (tournamentId: string, teamName: string) => {
    return PaymentModel.findOne({
      tournamentId,
      team: new RegExp(`^${escapeRegExp(teamName.trim())}$`, 'i'),
      status: 'paid',
    }).lean()
  },
  followTeam: async (accountId: string, team: string) => {
    if (!mongoose.isValidObjectId(accountId)) {
      return null
    }
    const name = team.trim()
    if (!name) {
      return null
    }

    await FollowModel.updateOne(
      { accountId, team: name },
      { $setOnInsert: { id: makeEntityId(), accountId, team: name, createdAt: new Date() } },
      { upsert: true },
    )
    return name
  },
  unfollowTeam: async (accountId: string, team: string) => {
    if (!mongoose.isValidObjectId(accountId)) {
      return false
    }
    const result = await FollowModel.deleteOne({ accountId, team: team.trim() })
    return result.deletedCount > 0
  },
  getFollowedTeams: async (accountId: string) => {
    if (!mongoose.isValidObjectId(accountId)) {
      return [] as string[]
    }
    const rows = await FollowModel.find({ accountId }).sort({ createdAt: -1 }).lean<Array<{ team: string }>>()
    return rows.map((row) => row.team)
  },
  getSquad: async (teamName: string) => {
    const team = teamName.trim()
    if (!team) {
      return [] as PlayerRecord[]
    }

    return PlayerModel.find({ team: new RegExp(`^${escapeRegExp(team)}$`, 'i') })
      .sort({ number: 1, name: 1 })
      .lean<PlayerRecord[]>()
  },
  addPlayer: async (payload: { team: string; name: string; number?: number; position?: string }) => {
    const created = await PlayerModel.create({
      id: makeEntityId(),
      team: payload.team.trim(),
      name: payload.name.trim(),
      number: payload.number,
      position: payload.position?.trim() ?? '',
    })

    return created.toObject() as PlayerRecord
  },
  updatePlayer: async (
    playerId: string,
    teamName: string,
    patch: { name?: string; number?: number; position?: string },
  ) => {
    const update: Record<string, unknown> = {}
    if (patch.name !== undefined) {
      update.name = patch.name.trim()
    }
    if (patch.number !== undefined) {
      update.number = patch.number
    }
    if (patch.position !== undefined) {
      update.position = patch.position.trim()
    }

    return PlayerModel.findOneAndUpdate(
      { id: playerId, team: new RegExp(`^${escapeRegExp(teamName.trim())}$`, 'i') },
      { $set: update },
      { returnDocument: 'after' },
    ).lean<PlayerRecord | null>()
  },
  deletePlayer: async (playerId: string, teamName: string) => {
    const result = await PlayerModel.deleteOne({
      id: playerId,
      team: new RegExp(`^${escapeRegExp(teamName.trim())}$`, 'i'),
    })
    return result.deletedCount > 0
  },
  findBookingConflict,
  findVenueClash: async (venue: string, kickoff: string, excludeMatchId?: string) => {
    const target = new Date(kickoff).getTime()
    if (!Number.isFinite(target) || !venue.trim()) {
      return null
    }

    const windowMs = 2 * 60 * 60 * 1000
    const candidates = await MatchModel.find({
      venue: new RegExp(`^${escapeRegExp(venue.trim())}$`, 'i'),
    }).lean<Array<{ id: string; kickoff: string; homeTeam: string; awayTeam: string }>>()

    return (
      candidates.find((match) => {
        if (excludeMatchId && match.id === excludeMatchId) {
          return false
        }
        const time = new Date(match.kickoff).getTime()
        return Number.isFinite(time) && Math.abs(time - target) < windowMs
      }) ?? null
    )
  },
  getMatches: async () => MatchModel.find().sort({ kickoff: 1 }).lean(),
  getMatchesForTeam: async (teamName: string) =>
    MatchModel.find({ $or: [{ homeTeam: teamName }, { awayTeam: teamName }] }).sort({ kickoff: 1 }).lean(),
  getMatchForCreatorTeam: async (matchId: string, teamName: string) =>
    MatchModel.findOne({ id: matchId, createdByTeam: teamName }).lean(),
  getMatchForParticipant: async (matchId: string, teamName: string) =>
    MatchModel.findOne({
      id: matchId,
      $or: [{ homeTeam: teamName }, { awayTeam: teamName }],
    }).lean(),
  getMatchesAwaitingScore: async (now = Date.now()) => {
    const reminderWindowMs = 7 * 24 * 60 * 60 * 1000
    const matches = await MatchModel.find({
      homeScore: { $exists: false },
      scoreReminderSentAt: { $exists: false },
      status: { $ne: 'postponed' },
    }).lean<
      Array<{
        id: string
        homeTeam: string
        awayTeam: string
        kickoff: string
        durationMinutes?: number
      }>
    >()

    return matches.filter((match) => {
      const kickoff = new Date(match.kickoff).getTime()
      if (!Number.isFinite(kickoff)) {
        return false
      }
      const end = kickoff + (match.durationMinutes ?? 90) * 60_000
      return end <= now && end >= now - reminderWindowMs
    })
  },
  getAccountIdsForTeams: async (teamNames: string[]) => {
    const names = [...new Set(teamNames.map((name) => name.trim()).filter(Boolean))]
    if (names.length === 0) {
      return []
    }

    const [accounts, teams] = await Promise.all([
      AccountModel.find({ team: { $in: names } }, { _id: 1 }).lean<
        Array<{ _id: mongoose.Types.ObjectId }>
      >(),
      TeamModel.find(
        { name: { $in: names }, ownerAccountId: { $exists: true } },
        { ownerAccountId: 1 },
      ).lean<Array<{ ownerAccountId?: mongoose.Types.ObjectId }>>(),
    ])

    const ids = new Set<string>()
    for (const account of accounts) {
      ids.add(account._id.toString())
    }
    for (const team of teams) {
      if (team.ownerAccountId) {
        ids.add(team.ownerAccountId.toString())
      }
    }

    return [...ids]
  },
  // Matches kicking off within the next 15 minutes (and not yet reminded).
  getMatchesStartingSoon: async (now = Date.now(), minutes = 15) => {
    const from = new Date(now)
    const to = new Date(now + minutes * 60_000)
    return MatchModel.find({
      startReminderSentAt: { $exists: false },
      status: { $ne: 'finished' },
      kickoff: { $gte: from.toISOString(), $lte: to.toISOString() },
    }).lean()
  },
  markStartReminderSent: async (matchIds: string[]) => {
    await MatchModel.updateMany(
      { id: { $in: matchIds } },
      { $set: { startReminderSentAt: new Date() } },
    )
  },
  // Matches that have just reached kickoff (and not yet announced).
  getMatchesKickingOff: async (now = Date.now()) => {
    const since = new Date(now - 10 * 60_000)
    return MatchModel.find({
      kickoffNotifiedAt: { $exists: false },
      kickoff: { $gte: since.toISOString(), $lte: new Date(now).toISOString() },
    }).lean()
  },
  markKickoffNotified: async (matchIds: string[]) => {
    await MatchModel.updateMany(
      { id: { $in: matchIds } },
      { $set: { kickoffNotifiedAt: new Date() } },
    )
  },
  // Matches whose regulation time has elapsed and that have a recorded score.
  getMatchesWithFreshResult: async (now = Date.now()) => {
    const candidates = await MatchModel.find({
      resultNotifiedAt: { $exists: false },
      homeScore: { $exists: true },
      awayScore: { $exists: true },
    }).lean()

    return candidates.filter((match) => {
      const kickoff = new Date(match.kickoff).getTime()
      if (!Number.isFinite(kickoff)) {
        return false
      }
      const end = kickoff + (match.durationMinutes ?? 90) * 60_000
      return end <= now
    })
  },
  markResultNotified: async (matchIds: string[]) => {
    await MatchModel.updateMany(
      { id: { $in: matchIds } },
      { $set: { resultNotifiedAt: new Date() } },
    )
  },
  getFanAccountIds: async () => {
    const accounts = await AccountModel.find({ role: { $in: ['fan', 'player'] } })
      .select({ _id: 1 })
      .lean<Array<{ _id: mongoose.Types.ObjectId }>>()
    return accounts.map((account) => account._id.toString())
  },
  markScoreReminderSent: async (matchIds: string[]) => {
    if (matchIds.length === 0) {
      return
    }

    await MatchModel.updateMany(
      { id: { $in: matchIds } },
      { $set: { scoreReminderSentAt: new Date() } },
    )
  },
  createNotifications: async (
    accountIds: string[],
    payload: {
      type: NotificationRecord['type']
      title: string
      message: string
      relatedMatchId?: string
    },
  ) => {
    if (accountIds.length === 0) {
      return
    }

    await NotificationModel.insertMany(
      accountIds.map((accountId) => ({
        id: crypto.randomUUID(),
        accountId,
        type: payload.type,
        title: payload.title,
        message: payload.message,
        relatedMatchId: payload.relatedMatchId,
        read: false,
        createdAt: new Date(),
      })),
    )
  },
  getResults: async () => ResultModel.find().sort({ playedOn: -1 }).lean(),
  getTournaments: async () => {
    const tournaments = await TournamentModel.find().sort({ createdAt: -1 }).lean<TournamentRecord[]>()
    return tournaments.map((tournament) => ({ ...tournament, status: getTournamentStatus(tournament) }))
  },
  getFixturesForTournament: async (tournamentId: string) =>
    MatchModel.find({ tournamentId }).sort({ round: 1, kickoff: 1 }).lean(),
  getTeamManagementAccountIds: async (teamName: string) =>
    (await findTeamManagementAccounts(teamName)).map((account) => account._id.toString()),
  getTeam: async (ownerAccountId?: string, teamName?: string) => {
    if (ownerAccountId) {
      if (mongoose.isValidObjectId(ownerAccountId)) {
        const owned = await TeamModel.findOne({ ownerAccountId }).sort({ updatedAt: -1 }).lean()
        if (owned) {
          return owned
        }
      }

      const safeTeamName = teamName?.trim()
      if (safeTeamName) {
        const byName = await TeamModel.findOne({ name: safeTeamName }).sort({ updatedAt: -1 }).lean()
        if (byName) {
          return byName
        }
      }

      // Signed-in users without a team (e.g. referees) have no profile of their own.
      return null
    }

    return TeamModel.findOne().sort({ updatedAt: -1 }).lean()
  },
  getTeams: async (sport?: string) => {
    const wantedSport = sport?.trim().toLowerCase() ?? ''
    const sportMatch = wantedSport
      ? {
          $or: [
            { sport: new RegExp(`^${escapeRegExp(sport!.trim())}$`, 'i') },
            { sports: new RegExp(`^${escapeRegExp(sport!.trim())}$`, 'i') },
          ],
        }
      : {}

    const playedTeams = wantedSport
      ? new Set(
          (
            await MatchModel.find({ sport: new RegExp(`^${escapeRegExp(sport!.trim())}$`, 'i') })
              .select({ homeTeam: 1, awayTeam: 1, _id: 0 })
              .lean<Array<{ homeTeam: string; awayTeam: string }>>()
          ).flatMap((match) => [match.homeTeam, match.awayTeam]),
        )
      : new Set<string>()

    const [accountTeams, savedTeams] = await Promise.all([
      AccountModel.find(sportMatch, { team: 1, county: 1, homeGround: 1, _id: 0 }).lean<
        Array<{ team?: string; county?: string; homeGround?: string }>
      >(),
      TeamModel.find({}, { name: 1, logoUrl: 1, manager: 1, county: 1, homeGround: 1, level: 1, bio: 1, updatedAt: 1, _id: 0 })
        .lean<Array<{ name?: string; logoUrl?: string; manager?: string; county?: string; homeGround?: string; level?: TeamLevel; bio?: string; updatedAt?: Date }>>(),
    ])

    const teamsByName = new Map<
      string,
      {
        name: string
        logoUrl?: string
        manager?: string
        county?: string
        homeGround?: string
        level?: TeamLevel
        bio?: string
        status?: 'active' | 'inactive'
        updatedAt?: string
      }
    >()

    for (const account of accountTeams) {
      const trimmed = account.team?.trim()
      if (trimmed) {
        teamsByName.set(trimmed, {
          name: trimmed,
          county: account.county?.trim() || undefined,
          homeGround: account.homeGround?.trim() || undefined,
          status: 'inactive',
        })
      }
    }

    for (const team of savedTeams) {
      const trimmed = team.name?.trim()
      if (trimmed) {
        teamsByName.set(trimmed, {
          name: trimmed,
          logoUrl: team.logoUrl?.trim() || undefined,
          manager: team.manager?.trim() || undefined,
          county: team.county?.trim() || undefined,
          homeGround: team.homeGround?.trim() || undefined,
          level: team.level,
          bio: team.bio?.trim() || undefined,
          status: 'active',
          updatedAt: team.updatedAt?.toISOString(),
        })
      }
    }

    // Include teams that have played this sport even if their account lists another sport.
    if (wantedSport) {
      for (const name of playedTeams) {
        const trimmed = name?.trim()
        if (trimmed && !teamsByName.has(trimmed)) {
          teamsByName.set(trimmed, { name: trimmed })
        }
      }
    }

    return Array.from(teamsByName.values()).sort((a, b) => a.name.localeCompare(b.name))
  },
  getRegisteredTeamNames: async () => {
    const [accountTeams, savedTeams] = await Promise.all([
      AccountModel.distinct('team'),
      TeamModel.find({}, { name: 1, _id: 0 }).lean<Array<{ name?: string }>>(),
    ])

    const names = new Set<string>()
    for (const teamName of accountTeams) {
      const trimmed = teamName?.trim()
      if (trimmed) {
        names.add(trimmed)
      }
    }
    for (const team of savedTeams) {
      const trimmed = team.name?.trim()
      if (trimmed) {
        names.add(trimmed)
      }
    }

    return [...names]
  },
  getGrounds: async () => {
    const [venues, homeGrounds, accountGrounds] = await Promise.all([
      MatchModel.distinct('venue'),
      TeamModel.find({}, { homeGround: 1, _id: 0 }).lean<Array<{ homeGround?: string }>>(),
      AccountModel.find({ homeGround: { $exists: true } }, { homeGround: 1, _id: 0 }).lean<
        Array<{ homeGround?: string }>
      >(),
    ])

    const grounds = new Set<string>()
    for (const venue of venues) {
      const trimmed = venue?.trim()
      if (trimmed) {
        grounds.add(trimmed)
      }
    }

    for (const team of homeGrounds) {
      const trimmed = team.homeGround?.trim()
      if (trimmed) {
        grounds.add(trimmed)
      }
    }

    for (const account of accountGrounds) {
      const trimmed = account.homeGround?.trim()
      if (trimmed) {
        grounds.add(trimmed)
      }
    }

    return Array.from(grounds).sort((a, b) => a.localeCompare(b))
  },
  setTeam: async (payload: TeamPayload, ownerAccountId: string, currentTeamName?: string) => {
    const name = payload.name.trim()
    const owner = mongoose.isValidObjectId(ownerAccountId)
      ? await AccountModel.findById(ownerAccountId).lean<AccountDoc | null>()
      : null
    const update = {
      name,
      manager: payload.manager?.trim() || owner?.name?.trim() || name,
      county: payload.county.trim(),
      homeGround: payload.homeGround.trim(),
      phone: payload.phone?.trim() || '',
      level: payload.level ?? 'Amateur',
      bio: payload.bio?.trim() ?? '',
      logoUrl: payload.logoUrl?.trim() || undefined,
      ownerAccountId,
    }

    const safeCurrentName = currentTeamName?.trim()
    const ownedBefore = await TeamModel.findOne({ ownerAccountId }).lean<TeamDoc | null>()
    const duplicate = await TeamModel.findOne({
      name: new RegExp(`^${escapeRegExp(name)}$`, 'i'),
    }).lean<TeamDoc | null>()
    const adoptingOwnTeam = Boolean(
      duplicate &&
        safeCurrentName &&
        duplicate.name.trim().toLowerCase() === safeCurrentName.trim().toLowerCase(),
    )
    if (duplicate && !ownedBefore && !adoptingOwnTeam) {
      const error = new Error(
        `Team "${duplicate.name}" is already registered. Select it from the registered teams instead of creating it again.`,
      ) as Error & { status?: number }
      error.status = 409
      throw error
    }
    if (duplicate && ownedBefore && String(duplicate._id) !== String(ownedBefore._id)) {
      const error = new Error(
        `Team "${duplicate.name}" is already registered. Choose a different name.`,
      ) as Error & { status?: number }
      error.status = 409
      throw error
    }

    // Only ever update the team owned by the caller — never the first team in the collection.
    const owned = await TeamModel.findOneAndUpdate({ ownerAccountId }, update, { returnDocument: 'after' }).lean()

    // Adopt a legacy/shared team document under the caller's current team name only,
    // so a manager cannot overwrite an unrelated team by typing its name.
    const team =
      owned ??
      (safeCurrentName
        ? await TeamModel.findOneAndUpdate(
            { name: new RegExp(`^${escapeRegExp(safeCurrentName)}$`, 'i') },
            update,
            { returnDocument: 'after' },
          ).lean()
        : null)
    const resolvedTeam = team ?? (await TeamModel.create(update)).toObject()

    // Keep the owner account's team and ground in sync so they can create matches.
    if (mongoose.isValidObjectId(ownerAccountId)) {
      await AccountModel.updateOne(
        { _id: ownerAccountId },
        { $set: { team: name, county: update.county, homeGround: update.homeGround } },
      )
    }

    return resolvedTeam
  },
  /**
   * Attach a team official (TM/coach/captain) to an already registered team so
   * multiple officials can manage one club without creating duplicate teams.
   */
  selectTeamForOfficial: async (teamName: string, accountId: string) => {
    const name = teamName.trim()
    if (!name || !mongoose.isValidObjectId(accountId)) {
      return null
    }

    const team = await TeamModel.findOne({
      name: new RegExp(`^${escapeRegExp(name)}$`, 'i'),
    }).lean<TeamDoc | null>()
    if (!team) {
      return null
    }

    const caller = await AccountModel.findById(accountId).lean<AccountDoc | null>()
    if (!caller) {
      return null
    }

    const ownedTeam = await TeamModel.findOne({ ownerAccountId: accountId }).lean<TeamDoc | null>()
    if (ownedTeam && ownedTeam.name.trim().toLowerCase() !== team.name.trim().toLowerCase()) {
      const error = new Error(
        `Your account already manages "${ownedTeam.name}". You cannot switch to another team.`,
      ) as Error & { status?: number }
      error.status = 409
      throw error
    }

    await AccountModel.updateOne(
      { _id: accountId },
      { $set: { team: team.name, county: team.county, homeGround: team.homeGround } },
    )

    return team
  },
  /**
   * Stable invite link for the caller's team. Created on first use so old teams
   * pick one up without a migration.
   */
  ensureTeamInviteToken: async (teamName: string) => {
    const name = teamName.trim()
    if (!name) {
      return null
    }

    const team = await TeamModel.findOne({ name: new RegExp(`^${escapeRegExp(name)}$`, 'i') }).lean<TeamDoc | null>()
    if (!team) {
      return null
    }
    if (team.inviteToken) {
      return { token: team.inviteToken, teamName: team.name }
    }

    const token = makeInviteToken()
    const updated = await TeamModel.findOneAndUpdate(
      { _id: team._id },
      { $set: { inviteToken: token } },
      { returnDocument: 'after' },
    ).lean<TeamDoc | null>()
    return updated?.inviteToken ? { token: updated.inviteToken, teamName: updated.name } : null
  },
  getTeamByInviteToken: async (token: string) => {
    const value = token.trim()
    if (!value) {
      return null
    }
    return TeamModel.findOne({ inviteToken: value }).lean<TeamDoc | null>()
  },
  createTeamJoinRequest: async (
    token: string,
    accountId: string,
    requestedRole: 'player' | 'fan',
  ) => {
    const team = await store.getTeamByInviteToken(token)
    if (!team) {
      return { status: 'not-found' as const }
    }

    const account = await AccountModel.findById(accountId).lean<AccountDoc | null>()
    if (!account) {
      return { status: 'unauthorized' as const }
    }

    if ((account.team ?? '').trim().toLowerCase() === team.name.trim().toLowerCase()) {
      return { status: 'member' as const, teamName: team.name }
    }

    const existing = await TeamJoinRequestModel.findOne({
      teamName: team.name,
      accountId,
      status: 'pending',
    }).lean<TeamJoinRequestRecord | null>()
    if (existing) {
      return { status: 'pending' as const, request: existing, teamName: team.name }
    }

    const request = await TeamJoinRequestModel.create({
      id: makeEntityId(),
      teamName: team.name,
      accountId,
      accountName: account.name,
      accountEmail: account.email,
      requestedRole,
      status: 'pending',
    })

    const managers = await findTeamManagementAccounts(team.name)
    for (const manager of managers) {
      await createNotification({
        accountId: manager._id.toString(),
        type: 'team-join-request',
        title: `${account.name} wants to join ${team.name}`,
        message: `Hi ${manager.name?.trim() || 'there'}, ${account.name} asked to join ${team.name} as a ${requestedRole}. Open the members list to approve them and set a role.`,
      })
    }

    return { status: 'created' as const, request: request.toObject(), teamName: team.name }
  },
  getTeamJoinRequests: async (teamName: string) => {
    const name = teamName.trim()
    if (!name) {
      return []
    }
    return TeamJoinRequestModel.find({
      teamName: new RegExp(`^${escapeRegExp(name)}$`, 'i'),
      status: 'pending',
    })
      .sort({ createdAt: -1 })
      .lean<TeamJoinRequestRecord[]>()
  },
  decideTeamJoinRequest: async (
    requestId: string,
    teamName: string,
    decision: 'approve' | 'decline',
    roleLabel: string,
    actorId: string,
  ) => {
    const request = await TeamJoinRequestModel.findOne({ id: requestId }).lean<TeamJoinRequestRecord | null>()
    if (!request) {
      return { status: 'not-found' as const }
    }
    if (request.teamName.trim().toLowerCase() !== teamName.trim().toLowerCase()) {
      return { status: 'forbidden' as const }
    }
    if (request.status !== 'pending') {
      return { status: 'already-handled' as const }
    }

    const respondedAt = new Date().toISOString()
    if (decision === 'decline') {
      await TeamJoinRequestModel.updateOne({ id: requestId }, { $set: { status: 'declined', respondedAt } })
      await createNotification({
        accountId: request.accountId.toString(),
        type: 'team-join-decision',
        title: `Your request to join ${request.teamName} was declined`,
        message: `${request.teamName} did not take up your request to join. You can ask a manager again from their invite link.`,
      })
      return { status: 'declined' as const }
    }

    const team = await TeamModel.findOne({ name: request.teamName }).lean<TeamDoc | null>()
    const updated = await AccountModel.findByIdAndUpdate(
      request.accountId,
      {
        $set: {
          role: roleLabel,
          team: request.teamName,
          county: team?.county ?? '',
          homeGround: team?.homeGround ?? '',
        },
      },
      { returnDocument: 'after' },
    ).lean<AccountDoc | null>()

    if (!updated) {
      return { status: 'account-missing' as const }
    }

    await TeamJoinRequestModel.updateOne({ id: requestId }, { $set: { status: 'approved', respondedAt } })
    // One club per account — park any other pending requests.
    await TeamJoinRequestModel.updateMany(
      { accountId: request.accountId, status: 'pending', id: { $ne: requestId } },
      { $set: { status: 'declined', respondedAt } },
    )

    await createNotification({
      accountId: request.accountId.toString(),
      type: 'team-join-decision',
      title: `You joined ${request.teamName}`,
      message: `Your request was approved by ${request.teamName}. You are now registered as ${roleLabel}.`,
    })

    void actorId
    // Never echo the stored password hash back to the API caller.
    return {
      status: 'approved' as const,
      account: {
        id: updated._id.toString(),
        name: updated.name,
        team: updated.team ?? '',
        role: updated.role,
      },
    }
  },
  getTeamMembers: async (teamName: string) => {
    const name = teamName.trim()
    if (!name) {
      return []
    }

    const members = await AccountModel.find({
      team: new RegExp(`^${escapeRegExp(name)}$`, 'i'),
    })
      .sort({ role: 1, name: 1 })
      .lean<AccountDoc[]>()

    return members.map((member) => ({
      id: member._id.toString(),
      name: member.name,
      email: member.email,
      role: member.role,
      avatar: member.avatar ?? '',
    }))
  },
  updateTeamMemberRole: async (teamName: string, accountId: string, roleLabel: string) => {
    if (!mongoose.isValidObjectId(accountId)) {
      return { status: 'not-found' as const }
    }

    const member = await AccountModel.findById(accountId).lean<AccountDoc | null>()
    if (!member || (member.team ?? '').trim().toLowerCase() !== teamName.trim().toLowerCase()) {
      return { status: 'not-found' as const }
    }

    // Never leave a club with no manager account.
    if (isManagementRole(member.role) && !isManagementRole(roleLabel)) {
      const managers = await findTeamManagementAccounts(teamName)
      if (managers.length <= 1) {
        return { status: 'last-manager' as const }
      }
    }

    const updated = await AccountModel.findByIdAndUpdate(
      accountId,
      { $set: { role: roleLabel } },
      { returnDocument: 'after' },
    ).lean<AccountDoc | null>()

    return updated
      ? {
          status: 'updated' as const,
          member: {
            id: updated._id.toString(),
            name: updated.name,
            email: updated.email,
            role: updated.role,
            avatar: updated.avatar ?? '',
          },
        }
      : { status: 'not-found' as const }
  },
  createTeamMemberInvite: async (
    token: string,
    name: string,
    contact: string,
    role: 'player' | 'fan',
  ) => {
    const team = await store.getTeamByInviteToken(token)
    if (!team) {
      return { status: 'not-found' as const }
    }

    const existing = await TeamMemberInviteModel.findOne({ teamName: team.name, contact }).lean<{
      id: string
    } | null>()
    if (existing) {
      return { status: 'duplicate' as const, teamName: team.name }
    }

    // Someone who already has an account joins immediately with the chosen role.
    const account = await AccountModel.findOne(
      contact.includes('@')
        ? { email: contact.toLowerCase() }
        : { phone: contact },
    ).lean<AccountDoc | null>()
    if (account) {
      if ((account.team ?? '').trim().toLowerCase() === team.name.trim().toLowerCase()) {
        return { status: 'member' as const, teamName: team.name }
      }
      await AccountModel.updateOne(
        { _id: account._id },
        {
          $set: {
            team: team.name,
            role: role === 'fan' ? 'Fan' : 'player',
            county: team.county ?? '',
            homeGround: team.homeGround ?? '',
          },
        },
      )
      return { status: 'linked' as const, teamName: team.name }
    }

    const invite = await TeamMemberInviteModel.create({
      id: makeEntityId(),
      teamName: team.name,
      name,
      contact,
      role,
    })

    return { status: 'created' as const, invite: invite.toObject(), teamName: team.name }
  },
  getTeamMemberInvites: async (teamName: string) => {
    const name = teamName.trim()
    if (!name) {
      return []
    }
    return TeamMemberInviteModel.find({
      teamName: new RegExp(`^${escapeRegExp(name)}$`, 'i'),
    })
      .sort({ createdAt: -1 })
      .lean<Array<{ id: string; teamName: string; name: string; contact: string; role: string; createdAt: string }>>()
  },
  removeTeamMemberInvite: async (teamName: string, inviteId: string) => {
    const result = await TeamMemberInviteModel.deleteOne({
      id: inviteId,
      teamName: new RegExp(`^${escapeRegExp(teamName.trim())}$`, 'i'),
    })
    return result.deletedCount > 0
  },
  claimTeamMemberInvitesForAccount: async (accountId: string, contact: string) => {
    const invite = await TeamMemberInviteModel.findOne({ contact }).sort({ createdAt: -1 }).lean<{
      id: string
      teamName: string
      role: string
    } | null>()
    if (!invite) {
      return null
    }

    const team = await TeamModel.findOne({ name: invite.teamName }).lean<TeamDoc | null>()
    const roleLabel = invite.role === 'fan' ? 'Fan' : 'player'
    await AccountModel.updateOne(
      { _id: accountId },
      {
        $set: {
          team: invite.teamName,
          role: roleLabel,
          county: team?.county ?? '',
          homeGround: team?.homeGround ?? '',
        },
      },
    )
    await TeamMemberInviteModel.deleteMany({ contact })
    return { teamName: invite.teamName, role: roleLabel }
  },
  findAccountByEmail: async (email: string) => {
    const account = await AccountModel.findOne({ email: email.toLowerCase() }).lean<AccountDoc | null>()
    return account ? toPublicAccount(account) : null
  },
  findAccountByContact: async (contact: string) => {
    const value = contact.trim()
    if (!value) {
      return null
    }
    const account = value.includes('@')
      ? await AccountModel.findOne({ email: value.toLowerCase() }).lean<AccountDoc | null>()
      : await AccountModel.findOne({ phone: value }).lean<AccountDoc | null>()
    return account ? toPublicAccount(account) : null
  },
  findAccountById: async (id: string) => {
    if (!mongoose.isValidObjectId(id)) {
      return null
    }

    const account = await AccountModel.findById(id).lean<AccountDoc | null>()
    return account ? toPublicAccount(account) : null
  },
  createAccount: async (payload: Omit<AccountRecord, 'id'>) => {
    const email = payload.email?.trim().toLowerCase() ?? ''
    const phone = payload.phone?.trim() ?? ''
    const account = await AccountModel.create({
      name: payload.name,
      team: payload.team ?? '',
      county: payload.county ?? '',
      homeGround: payload.homeGround ?? '',
      role: payload.role,
      sport: payload.sport,
      sports: [payload.sport],
      ...(email ? { email } : {}),
      ...(phone ? { phone } : {}),
      password: hashPassword(payload.password),
      avatar: payload.avatar ?? '',
      // Phone-only accounts have no address to verify.
      emailVerified: !email,
    })

    return toPublicAccount(account.toObject() as AccountDoc)
  },
  updateAccountProfile: async (accountId: string, team: string, county: string, homeGround: string) => {
    if (!mongoose.isValidObjectId(accountId)) {
      return null
    }

    const account = await AccountModel.findByIdAndUpdate(
      accountId,
      { $set: { team, county, homeGround } },
      { returnDocument: 'after' },
    ).lean<AccountDoc | null>()

    return account ? toPublicAccount(account) : null
  },
  updateAccountSports: async (accountId: string, sports: string[]) => {
    if (!mongoose.isValidObjectId(accountId)) {
      return null
    }

    const account = await AccountModel.findByIdAndUpdate(
      accountId,
      { $set: { sports } },
      { returnDocument: 'after' },
    ).lean<AccountDoc | null>()

    return account ? toPublicAccount(account) : null
  },
  updateAccountAvatar: async (accountId: string, avatar: string) => {
    if (!mongoose.isValidObjectId(accountId)) {
      return null
    }

    const account = await AccountModel.findByIdAndUpdate(
      accountId,
      { $set: { avatar } },
      { returnDocument: 'after' },
    ).lean<AccountDoc | null>()

    return account ? toPublicAccount(account) : null
  },
  createAuthToken: async (accountId: string, type: 'reset' | 'verify', ttlMinutes = 60) => {
    if (!mongoose.isValidObjectId(accountId)) {
      return null
    }

    const token = crypto.randomBytes(32).toString('hex')
    const expiresAt = new Date(Date.now() + ttlMinutes * 60_000)
    await AuthTokenModel.create({ token, accountId, type, expiresAt })
    return { token, expiresAt }
  },
  consumeAuthToken: async (token: string, type: 'reset' | 'verify') => {
    const record = await AuthTokenModel.findOne({ token, type, usedAt: { $exists: false } }).lean<{
      _id: mongoose.Types.ObjectId
      accountId: mongoose.Types.ObjectId
      expiresAt: Date
    } | null>()

    if (!record || new Date(record.expiresAt).getTime() < Date.now()) {
      return null
    }

    await AuthTokenModel.updateOne({ _id: record._id }, { usedAt: new Date() })
    return record.accountId.toString()
  },
  setAccountPassword: async (accountId: string, password: string) => {
    if (!mongoose.isValidObjectId(accountId)) {
      return null
    }

    const account = await AccountModel.findByIdAndUpdate(
      accountId,
      { password: hashPassword(password) },
      { returnDocument: 'after' },
    ).lean<AccountDoc | null>()

    if (!account) {
      return null
    }

    // Changing the password signs every existing session out.
    await SessionModel.deleteMany({ accountId: account._id })
    return toPublicAccount(account)
  },
  markEmailVerified: async (accountId: string) => {
    if (!mongoose.isValidObjectId(accountId)) {
      return null
    }

    const account = await AccountModel.findByIdAndUpdate(
      accountId,
      { emailVerified: true },
      { returnDocument: 'after' },
    ).lean<AccountDoc | null>()

    return account ? toPublicAccount(account) : null
  },
  authenticate: async (identifier: string, password: string) => {
    const value = identifier.trim()
    const account = value.includes('@')
      ? await AccountModel.findOne({ email: value.toLowerCase() }).lean<AccountDoc | null>()
      : await AccountModel.findOne({ phone: value }).lean<AccountDoc | null>()
    if (!account) {
      return { status: 'not-found' as const }
    }

    if (!verifyPassword(account.password, password)) {
      return { status: 'invalid' as const }
    }

    // Transparently upgrade legacy plain-text passwords to a salted hash.
    if (!isHashedPassword(account.password)) {
      await AccountModel.updateOne({ _id: account._id }, { password: hashPassword(password) })
    }

    return { status: 'ok' as const, account: toPublicAccount(account) }
  },
  listAccounts: async () => {
    const accounts = await AccountModel.find(
      {},
      { name: 1, team: 1, role: 1, sport: 1, email: 1, createdAt: 1 },
    )
      .sort({ createdAt: 1 })
      .lean<AccountSummaryDoc[]>()

    return accounts.map(toAdminAccount)
  },
  assignAccountTeam: async (
    accountId: string,
    payload: { role: string; team: string; county?: string; homeGround?: string },
  ) => {
    if (!mongoose.isValidObjectId(accountId)) {
      return null
    }

    const account = await AccountModel.findByIdAndUpdate(
      accountId,
      {
        $set: {
          role: payload.role,
          team: payload.team,
          county: payload.team ? payload.county ?? '' : '',
          homeGround: payload.team ? payload.homeGround ?? '' : '',
        },
      },
      { returnDocument: 'after' },
    ).lean<AccountDoc | null>()

    return account ? toPublicAccount(account) : null
  },
  setAccountRole: async (accountId: string, role: string) => {
    if (!mongoose.isValidObjectId(accountId)) {
      return null
    }

    const account = await AccountModel.findByIdAndUpdate(accountId, { role }, { returnDocument: 'after' }).lean<AccountSummaryDoc | null>()
    return account ? toAdminAccount(account) : null
  },
  setAccountRoleByEmail: async (email: string, role: string) => {
    const account = await AccountModel.findOneAndUpdate(
      { email: email.toLowerCase() },
      { role },
      { returnDocument: 'after' },
    ).lean<AccountSummaryDoc | null>()

    return account ? toAdminAccount(account) : null
  },
  deleteAccount: async (accountId: string) => {
    if (!mongoose.isValidObjectId(accountId)) {
      return null
    }

    const account = await AccountModel.findByIdAndDelete(accountId).lean<AccountSummaryDoc | null>()
    if (!account) {
      return null
    }

    // Invalidate every session belonging to the deleted account.
    await SessionModel.deleteMany({ accountId: account._id })
    return toAdminAccount(account)
  },
  createSession: async (accountId: string) => {
    const createdAt = new Date()
    const expiresAt = new Date(createdAt.getTime() + SESSION_TTL_MS)
    const session = await SessionModel.create({
      token: crypto.randomUUID(),
      accountId,
      createdAt,
      expiresAt,
    })

    return {
      token: session.token,
      accountId: session.accountId.toString(),
      createdAt: session.createdAt.toISOString(),
      expiresAt: session.expiresAt.toISOString(),
    } satisfies SessionRecord
  },
  getSession: async (token: string) => {
    const session = await SessionModel.findOne({ token }).lean<SessionDoc | null>()
    if (!session) {
      return null
    }

    // Legacy sessions created before expiries were added get created-at + TTL.
    const createdAt = new Date(session.createdAt)
    const expiresAt = session.expiresAt
      ? new Date(session.expiresAt)
      : new Date(createdAt.getTime() + SESSION_TTL_MS)

    if (!Number.isFinite(expiresAt.getTime()) || expiresAt.getTime() <= Date.now()) {
      await SessionModel.deleteOne({ token })
      return null
    }

    if (!session.expiresAt) {
      await SessionModel.updateOne({ token }, { $set: { expiresAt } })
    }

    return {
      token: session.token,
      accountId: session.accountId.toString(),
      createdAt: createdAt.toISOString(),
      expiresAt: expiresAt.toISOString(),
    } satisfies SessionRecord
  },
  clearSession: async (token: string) => {
    await SessionModel.deleteOne({ token })
  },
  getNotifications: async (accountId: string) => {
    if (!mongoose.isValidObjectId(accountId)) {
      return []
    }

    return NotificationModel.find({ accountId }).sort({ createdAt: -1 }).lean()
  },
  markNotificationRead: async (notificationId: string, accountId: string) => {
    if (!mongoose.isValidObjectId(accountId)) {
      return null
    }

    const updated = await NotificationModel.findOneAndUpdate(
      { id: notificationId, accountId },
      { read: true },
      { returnDocument: 'after' },
    ).lean()

    return updated
  },
  addResult: async (payload: {
    homeTeam: string
    awayTeam: string
    homeScore: number
    awayScore: number
    venue: string
    playedOn: string
    reportedBy: string
    engagement?: {
      likes: number
      comments: number
      rating: number
      ratingCount: number
    }
  }) => {
    const result = await ResultModel.create({
      id: makeEntityId(),
      homeTeam: payload.homeTeam,
      awayTeam: payload.awayTeam,
      homeScore: payload.homeScore,
      awayScore: payload.awayScore,
      venue: payload.venue,
      playedOn: payload.playedOn,
      reportedBy: payload.reportedBy,
      engagement: payload.engagement ?? {
        likes: 0,
        comments: 0,
        rating: 0,
        ratingCount: 0,
      },
    })

    return result.toObject()
  },
  addTournament: async (payload: {
    sport: string
    format: string
    name: string
    period: string
    startDate?: string
    endDate?: string
    venue: string
    status: TournamentStatus
    type?: 'open' | 'closed'
    ownerTeam?: string
    registeredTeams?: string[]
    maxTeams?: number
    entryFee?: number
  }) => {
    const registeredTeams = (payload.registeredTeams?.length ? payload.registeredTeams : payload.ownerTeam ? [payload.ownerTeam] : [])
      .map((teamName) => teamName.trim())
      .filter(Boolean)

    const tournament = await TournamentModel.create({
      id: makeEntityId(),
      sport: payload.sport,
      format: payload.format,
      name: payload.name,
      period: payload.period,
      startDate: payload.startDate,
      endDate: payload.endDate,
      venue: payload.venue,
      status: payload.status,
      type: payload.type === 'closed' ? 'closed' : 'open',
      ownerTeam: payload.ownerTeam?.trim() || undefined,
      entryFee: payload.entryFee ?? 0,
      registeredTeams,
      maxTeams: payload.maxTeams ?? undefined,
    })

    return tournament.toObject() as TournamentRecord
  },
  registerTeamForTournament: async (tournamentId: string, teamName: string) => {
    const safeTeamName = teamName.trim()
    if (!safeTeamName) {
      return null
    }

    const existing = await TournamentModel.findOne({ id: tournamentId }).lean<TournamentRecord | null>()
    if (!existing) {
      return null
    }

    if (getTournamentStatus(existing) !== 'registration open') {
      return 'closed' as const
    }

    // Closed tournaments have an owner-defined roster; teams cannot self-register.
    if ((existing.type ?? 'open') === 'closed') {
      return 'closed' as const
    }

    if (
      existing.maxTeams !== undefined &&
      existing.maxTeams !== null &&
      existing.registeredTeams.length >= existing.maxTeams
    ) {
      return 'full' as const
    }

    return TournamentModel.findOneAndUpdate(
      { id: tournamentId },
      { $addToSet: { registeredTeams: safeTeamName } },
      { returnDocument: 'after' },
    ).lean<TournamentRecord | null>()
  },
  setTournamentTeams: async (tournamentId: string, ownerTeam: string, teams: string[]) => {
    const existing = await TournamentModel.findOne({ id: tournamentId }).lean<TournamentRecord | null>()
    if (!existing) {
      return { status: 'not-found' as const }
    }

    if ((existing.type ?? 'open') !== 'closed') {
      return { status: 'not-closed' as const }
    }

    if ((existing.ownerTeam ?? '').trim() !== ownerTeam.trim()) {
      return { status: 'forbidden' as const }
    }

    const currentStatus = getTournamentStatus(existing)
    if (currentStatus === 'ongoing' || currentStatus === 'finished') {
      return { status: 'started' as const }
    }

    const normalized = [...new Set(teams.map((teamName) => teamName.trim()).filter(Boolean))]
    if (normalized.length < 2) {
      return { status: 'too-few' as const }
    }

    if (
      existing.maxTeams !== undefined &&
      existing.maxTeams !== null &&
      normalized.length > existing.maxTeams
    ) {
      return { status: 'too-many' as const }
    }

    const updated = await TournamentModel.findOneAndUpdate(
      { id: tournamentId },
      { $set: { registeredTeams: normalized } },
      { returnDocument: 'after' },
    ).lean<TournamentRecord | null>()

    return { status: 'ok' as const, tournament: updated }
  },
  updateMatchStatus: async (matchId: string, status: string) =>
    MatchModel.findOneAndUpdate(
      { id: matchId },
      { $set: { status } },
      { returnDocument: 'after' },
    ).lean(),
  addMatch: async (payload: {
    homeTeam: string
    awayTeam: string
    venue: string
    kickoff: string
    durationMinutes: number
    raceTo?: number
    sets?: number
    category: 'League' | 'Friendly' | 'Cup'
    sport: string
    comment?: string
    createdByTeam: string
    createdByAccountId: string
    referee?: string
    intraSquad?: boolean
    tournamentId?: string
    round?: number
  }) => {
    const match = await MatchModel.create({
      id: makeEntityId(),
      homeTeam: payload.homeTeam,
      awayTeam: payload.awayTeam,
      venue: payload.venue,
      kickoff: payload.kickoff,
      durationMinutes: payload.durationMinutes,
      // Pool is won by racks; volleyball/tennis are won over sets.
      raceTo: payload.raceTo ?? (payload.sport === 'Pool Table' ? 5 : undefined),
      sets: payload.sets ?? (SET_SPORTS.has(payload.sport) ? 3 : undefined),
      category: payload.category,
      sport: payload.sport,
      createdByTeam: payload.createdByTeam,
      createdByAccountId: payload.createdByAccountId,
      referee: payload.referee?.trim() || '',
      intraSquad: Boolean(payload.intraSquad),
      // Tournament fixtures are drawn by the organiser; only standalone
      // cross-club invitations wait for the other team to accept.
      status: payload.intraSquad || payload.tournamentId ? 'scheduled' : 'pending',
      comments: payload.comment?.trim()
        ? [
            {
              id: crypto.randomUUID(),
              text: payload.comment.trim(),
              authorName: payload.createdByTeam || 'Match announcement',
              authorAccountId: payload.createdByAccountId,
              likes: 0,
              likedByAccountIds: [],
              createdAt: new Date().toISOString(),
              replies: [],
            },
          ]
        : [],
      engagement: {
        likes: 0,
        comments: 0,
        rating: 0,
        ratingCount: 0,
      },
      tournamentId: payload.tournamentId,
      round: payload.round,
    })

    return match.toObject()
  },
  getFriendlyRequests: async () => {
    const requests = await FriendlyRequestModel.find().sort({ createdAt: -1 }).lean()
    return requests.map((request) => ({
      ...request,
      requesterAccountId: request.requesterAccountId?.toString?.() ?? String(request.requesterAccountId),
      recipientAccountId: request.recipientAccountId?.toString?.() ?? String(request.recipientAccountId),
    }))
  },
  getRefereeBookings: async (accountId: string, refereeName: string) => {
    const escaped = refereeName.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    const filters: Array<Record<string, unknown>> = []
    if (mongoose.isValidObjectId(accountId)) {
      filters.push({ refereeAccountId: new mongoose.Types.ObjectId(accountId) })
    }
    if (escaped) {
      filters.push({ referee: { $regex: `^${escaped}$`, $options: 'i' } })
    }
    if (filters.length === 0) {
      return []
    }

    const requests = await FriendlyRequestModel.find({ $or: filters })
      .sort({ preferredDate: 1, preferredTime: 1 })
      .lean()
    return requests.map((request) => ({
      ...request,
      requesterAccountId: request.requesterAccountId?.toString?.() ?? String(request.requesterAccountId),
      recipientAccountId: request.recipientAccountId?.toString?.() ?? String(request.recipientAccountId),
    }))
  },
  getUnclaimedFriendlies: async () => {
    const rows = await FriendlyRequestModel.find({
      status: { $ne: 'declined' },
      $or: [{ referee: { $exists: false } }, { referee: '' }, { referee: null }],
    })
      .sort({ preferredDate: 1 })
      .limit(50)
      .lean<FriendlyRequestRecord[]>()
    return rows
  },
  getUnclaimedMatches: async () => {
    return MatchModel.find({
      $or: [{ referee: { $exists: false } }, { referee: '' }],
      status: { $ne: 'finished' },
    })
      .sort({ kickoff: 1 })
      .limit(50)
      .lean()
  },
  claimFriendlyAsReferee: async (requestId: string, accountId: string, refereeName: string) => {
    const request = await FriendlyRequestModel.findOneAndUpdate(
      {
        id: requestId,
        $or: [{ referee: { $exists: false } }, { referee: '' }, { referee: null }],
      },
      {
        $set: {
          referee: refereeName,
          refereeAccountId: mongoose.isValidObjectId(accountId) ? accountId : undefined,
          refereeStatus: 'accepted',
          refereeRespondedAt: new Date().toISOString(),
        },
      },
      { returnDocument: 'after' },
    ).lean<FriendlyRequestRecord | null>()

    if (!request) {
      return null
    }

    for (const target of [request.requesterAccountId, request.recipientAccountId]) {
      if (target && mongoose.isValidObjectId(target.toString())) {
        await createNotification({
          accountId: target.toString(),
          type: 'friendly-accepted',
          title: 'Referee assigned',
          message: `${refereeName} will referee ${request.requesterTeam} vs ${request.recipientTeam} on ${request.preferredDate}.`,
          relatedFriendlyRequestId: request.id,
        })
      }
    }

    return request
  },
  claimMatchAsReferee: async (matchId: string, refereeName: string) => {
    const match = await MatchModel.findOneAndUpdate(
      {
        id: matchId,
        $or: [{ referee: { $exists: false } }, { referee: '' }],
      },
      { $set: { referee: refereeName } },
      { returnDocument: 'after' },
    ).lean()

    if (!match) {
      return null
    }

    const ownerAccountId = await store.getAccountIdForTeam(match.homeTeam)
    if (ownerAccountId) {
      await createNotification({
        accountId: ownerAccountId,
        type: 'friendly-accepted',
        title: 'Referee assigned',
        message: `${refereeName} will referee ${match.homeTeam} vs ${match.awayTeam}.`,
        relatedMatchId: match.id,
      })
    }

    return match
  },
  getIndividualSportStats: async (accountId: string, sport: string) => {
    if (!mongoose.isValidObjectId(accountId) || !sport.trim()) {
      return { played: 0, wins: 0, draws: 0, losses: 0, next: null }
    }

    const rows = await FriendlyRequestModel.find({
      sport,
      status: 'accepted',
      $or: [{ requesterAccountId: accountId }, { recipientAccountId: accountId }],
    })
      .sort({ preferredDate: 1 })
      .lean<FriendlyRequestRecord[]>()

    let played = 0
    let wins = 0
    let draws = 0
    let losses = 0
    let next: { opponent: string; when: string; venue: string } | null = null
    const today = new Date().toISOString().slice(0, 10)

    for (const row of rows) {
      const isHome = row.requesterAccountId?.toString() === accountId
      const opponent = isHome ? row.recipientTeam : row.requesterTeam
      if (row.report) {
        played += 1
        const mine = isHome ? row.report.homeScore : row.report.awayScore
        const theirs = isHome ? row.report.awayScore : row.report.homeScore
        if (mine > theirs) wins += 1
        else if (mine === theirs) draws += 1
        else losses += 1
      } else if (!next && row.preferredDate >= today) {
        next = { opponent, when: `${row.preferredDate} ${row.preferredTime}`, venue: row.location }
      }
    }

    return { played, wins, draws, losses, next }
  },
  getPlayersBySport: async (sport: string) => {
    const wanted = sport?.trim() ?? ''
    const sportFilter = wanted
      ? {
          $or: [
            { sport: new RegExp(`^${escapeRegExp(wanted)}$`, 'i') },
            { sports: new RegExp(`^${escapeRegExp(wanted)}$`, 'i') },
          ],
        }
      : {}
    // Individual sports are open to every role (a TM can also play pool), so
    // only restrict roles when no individual sport is being searched.
    const roleFilter = isIndividualSport(wanted) ? {} : { role: { $in: ['player', 'fan'] } }
    const accounts = await AccountModel.find({ ...roleFilter, ...sportFilter })
      .select({ name: 1, sport: 1, avatar: 1 })
      .sort({ name: 1 })
      .lean<Array<{ _id: mongoose.Types.ObjectId; name: string; sport: string; avatar?: string }>>()
    return accounts.map((account) => ({
      id: account._id.toString(),
      name: account.name,
      sport: account.sport,
      avatar: account.avatar ?? '',
    }))
  },
  getReferees: async () => {
    const referees = await AccountModel.find({ role: 'referee' })
      .select({ name: 1 })
      .sort({ name: 1 })
      .lean<Array<{ _id: mongoose.Types.ObjectId; name: string }>>()
    return referees.map((referee) => ({ id: referee._id.toString(), name: referee.name }))
  },
  getMatchById: async (matchId: string) => {
    if (!matchId) {
      return null
    }
    return MatchModel.findOne({ id: matchId }).lean()
  },
  setMatchLineup: async (
    matchId: string,
    lineup: {
      team: string
      format: number
      starters: Array<{ id?: string; name: string; number?: number; position?: string }>
      substitutes: Array<{ id?: string; name: string; number?: number; position?: string }>
      updatedBy?: string
    },
  ) => {
    const match = await MatchModel.findOne({ id: matchId }).lean()
    if (!match) {
      return null
    }
    type LineupEntry = {
      team: string
      format: number
      starters: Array<{ id?: string; name: string; number?: number; position?: string }>
      substitutes: Array<{ id?: string; name: string; number?: number; position?: string }>
      updatedAt?: string
      updatedBy?: string
    }
    const rawLineups = (match as { lineups?: unknown }).lineups
    const current: LineupEntry[] = Array.isArray(rawLineups) ? (rawLineups as LineupEntry[]) : []
    const next = current.filter(
      (entry) => String(entry.team).trim().toLowerCase() !== lineup.team.trim().toLowerCase(),
    )
    next.push({
      team: lineup.team,
      format: lineup.format,
      starters: lineup.starters,
      substitutes: lineup.substitutes,
      updatedAt: new Date().toISOString(),
      updatedBy: lineup.updatedBy,
    })
    return MatchModel.findOneAndUpdate(
      { id: matchId },
      { $set: { lineups: next } },
      { returnDocument: 'after' },
    ).lean()
  },
  updateMatchDetails: async (
    matchId: string,
    patch: {
      kickoff?: string
      venue?: string
      durationMinutes?: number
      raceTo?: number
      sets?: number
      referee?: string
      status?: string
    },
  ) => {
    const update: Record<string, unknown> = {}
    if (patch.kickoff) update.kickoff = patch.kickoff
    if (patch.venue) update.venue = patch.venue.trim()
    if (Number.isFinite(patch.durationMinutes)) update.durationMinutes = Number(patch.durationMinutes)
    if (Number.isFinite(patch.raceTo) && Number(patch.raceTo) > 0) update.raceTo = Number(patch.raceTo)
    if (Number.isFinite(patch.sets) && Number(patch.sets) > 0) update.sets = Number(patch.sets)
    if (patch.referee !== undefined) update.referee = patch.referee.trim()
    if (patch.status) update.status = patch.status
    if (Object.keys(update).length === 0) {
      return null
    }

    return MatchModel.findOneAndUpdate({ id: matchId }, { $set: update }, { returnDocument: 'after' }).lean()
  },
  getAccountIdByName: async (name: string) => {
    const account = await AccountModel.findOne({
      name: new RegExp(`^${escapeRegExp(name.trim())}$`, 'i'),
    }).lean<AccountDoc | null>()
    return account ? account._id.toString() : null
  },
  getAccountIdForTeam: async (teamName: string) => {
    const account = await AccountModel.findOne({
      team: new RegExp(`^${escapeRegExp(teamName.trim())}$`, 'i'),
    }).lean<AccountDoc | null>()
    return account ? account._id.toString() : null
  },
  updateMatchKickoff: async (matchId: string, teamName: string, kickoff: string) => {
    return MatchModel.findOneAndUpdate(
      {
        id: matchId,
        createdByTeam: teamName,
      },
      { kickoff },
      { returnDocument: 'after' },
    ).lean()
  },
  updateMatchScore: async (
    matchId: string,
    teamName: string,
    homeScore: number,
    awayScore: number,
    goals: Array<{ team: string; scorer: string; assist?: string }> = [],
  ) => {
    const normalizedGoals = goals
      .map((goal) => ({
        id: crypto.randomUUID(),
        team: goal.team.trim(),
        scorer: goal.scorer.trim(),
        assist: goal.assist?.trim() || undefined,
      }))
      .filter((goal) => goal.team && goal.scorer)

    // Either participating team may report the score.
    return MatchModel.findOneAndUpdate(
      {
        id: matchId,
        $or: [{ homeTeam: teamName }, { awayTeam: teamName }],
      },
      {
        homeScore,
        awayScore,
        goals: normalizedGoals,
        status: 'finished',
      },
      { returnDocument: 'after' },
    ).lean()
  },
  logAudit: async (payload: {
    actorId?: string
    actorName?: string
    action: string
    targetType?: string
    targetId?: string
    detail?: string
  }) => {
    await AuditLogModel.create({
      id: makeEntityId(),
      actorId: payload.actorId ?? '',
      actorName: payload.actorName ?? '',
      action: payload.action,
      targetType: payload.targetType ?? '',
      targetId: payload.targetId ?? '',
      detail: payload.detail ?? '',
    })
  },
  getAuditLog: async (limit = 200) =>
    AuditLogModel.find().sort({ createdAt: -1 }).limit(limit).lean(),
  createContentReport: async (payload: {
    reporterAccountId: string
    reporterName: string
    matchId?: string
    commentId?: string
    reason: string
  }) => {
    const report = await ContentReportModel.create({
      id: makeEntityId(),
      reporterAccountId: payload.reporterAccountId,
      reporterName: payload.reporterName,
      matchId: payload.matchId ?? '',
      commentId: payload.commentId ?? '',
      reason: payload.reason.trim(),
    })
    return report.toObject()
  },
  getContentReports: async () =>
    ContentReportModel.find().sort({ status: 1, createdAt: -1 }).limit(200).lean(),
  resolveContentReport: async (reportId: string) =>
    ContentReportModel.findOneAndUpdate(
      { id: reportId },
      { $set: { status: 'resolved', resolvedAt: new Date() } },
      { returnDocument: 'after' },
    ).lean(),
  exportRows: async (kind: string) => {
    if (kind === 'accounts') {
      const accounts = await AccountModel.find().sort({ createdAt: -1 }).lean<
        Array<{ name: string; email: string; role: string; team: string; county: string; sport: string; createdAt?: Date }>
      >()
      return accounts.map((account) => ({
        name: account.name,
        email: account.email,
        role: account.role,
        team: account.team,
        county: account.county,
        sport: account.sport,
        joined: account.createdAt ? new Date(account.createdAt).toISOString().slice(0, 10) : '',
      }))
    }

    if (kind === 'matches') {
      const matches = await MatchModel.find().sort({ kickoff: -1 }).lean<
        Array<{ kickoff: string; homeTeam: string; awayTeam: string; venue: string; sport: string; category: string; homeScore?: number; awayScore?: number; status: string }>
      >()
      return matches.map((match) => ({
        kickoff: match.kickoff,
        homeTeam: match.homeTeam,
        awayTeam: match.awayTeam,
        homeScore: match.homeScore ?? '',
        awayScore: match.awayScore ?? '',
        venue: match.venue,
        sport: match.sport,
        category: match.category,
        status: match.status,
      }))
    }

    if (kind === 'results') {
      const results = await ResultModel.find().sort({ playedOn: -1 }).lean<
        Array<{ playedOn: string; homeTeam: string; awayTeam: string; homeScore: number; awayScore: number; venue: string; reportedBy: string }>
      >()
      return results.map((result) => ({
        playedOn: result.playedOn,
        homeTeam: result.homeTeam,
        awayTeam: result.awayTeam,
        homeScore: result.homeScore,
        awayScore: result.awayScore,
        venue: result.venue,
        reportedBy: result.reportedBy,
      }))
    }

    const payments = await PaymentModel.find().sort({ createdAt: -1 }).lean<
      Array<{ tournamentId: string; team: string; amount: number; status: string; phone?: string; receipt?: string; createdAt: Date }>
    >()
    return payments.map((payment) => ({
      tournamentId: payment.tournamentId,
      team: payment.team,
      amount: payment.amount,
      status: payment.status,
      phone: payment.phone ?? '',
      receipt: payment.receipt ?? '',
      created: new Date(payment.createdAt).toISOString(),
    }))
  },
  createRescheduleRequest: async (payload: {
    matchId: string
    requestedBy: string
    requestedByAccountId?: string
    currentKickoff: string
    newKickoff: string
    reason?: string
  }) => {
    const request = await RescheduleModel.create({
      id: makeEntityId(),
      matchId: payload.matchId,
      requestedBy: payload.requestedBy,
      requestedByAccountId: payload.requestedByAccountId,
      currentKickoff: payload.currentKickoff,
      newKickoff: payload.newKickoff,
      reason: payload.reason?.trim() ?? '',
      status: 'pending',
    })

    return request.toObject()
  },
  getPendingReschedule: async (matchId: string) => {
    return RescheduleModel.findOne({ matchId, status: 'pending' }).lean()
  },
  respondToReschedule: async (requestId: string, accept: boolean) => {
    const request = await RescheduleModel.findOneAndUpdate(
      { id: requestId, status: 'pending' },
      { status: accept ? 'accepted' : 'declined' },
      { returnDocument: 'after' },
    ).lean<{ matchId: string; newKickoff: string } | null>()

    if (!request) {
      return null
    }

    if (accept) {
      await MatchModel.updateOne({ id: request.matchId }, { $set: { kickoff: request.newKickoff } })
    }

    return request
  },
  addMatchEvent: async (
    matchId: string,
    teamName: string,
    payload: { type: 'goal' | 'yellow' | 'red' | 'sub'; player: string; assist?: string; minute?: number; note?: string },
  ) => {
    const event = {
      id: crypto.randomUUID(),
      team: teamName,
      type: payload.type,
      player: payload.player.trim(),
      assist: payload.assist?.trim() || undefined,
      minute: Number.isFinite(payload.minute) ? Number(payload.minute) : undefined,
      note: payload.note?.trim() || undefined,
      createdAt: new Date().toISOString(),
    }

    const updated = await MatchModel.findOneAndUpdate(
      {
        id: matchId,
        $or: [{ homeTeam: teamName }, { awayTeam: teamName }],
      },
      { $push: { events: event } },
      { returnDocument: 'after' },
    ).lean()

    return updated
  },
  deleteMatchEvent: async (matchId: string, teamName: string, eventId: string) => {
    return MatchModel.findOneAndUpdate(
      { id: matchId, $or: [{ homeTeam: teamName }, { awayTeam: teamName }] },
      { $pull: { events: { id: eventId } } },
      { returnDocument: 'after' },
    ).lean()
  },
  likeMatch: async (matchId: string, accountId: string) => {
    // Single conditional update handles the happy path; only fall back to a lookup
    // to tell "already liked" apart from "match missing".
    const updated = await MatchModel.findOneAndUpdate(
      { id: matchId, likedByAccountIds: { $ne: accountId } },
      {
        $inc: { 'engagement.likes': 1 },
        $addToSet: { likedByAccountIds: accountId },
      },
      { returnDocument: 'after' },
    ).lean()

    if (updated) {
      return { status: 'updated' as const, match: updated }
    }

    const exists = await MatchModel.exists({ id: matchId })
    return exists ? { status: 'already-liked' as const } : { status: 'not-found' as const }
  },
  unlikeMatch: async (matchId: string, accountId: string) => {
    const updated = await MatchModel.findOneAndUpdate(
      { id: matchId, likedByAccountIds: accountId },
      {
        $inc: { 'engagement.likes': -1 },
        $pull: { likedByAccountIds: accountId },
      },
      { returnDocument: 'after' },
    ).lean()

    if (updated) {
      return { status: 'updated' as const, match: updated }
    }

    const exists = await MatchModel.exists({ id: matchId })
    return exists ? { status: 'not-liked' as const } : { status: 'not-found' as const }
  },
  commentOnMatch: async (matchId: string, comment: string, authorName: string, authorAccountId: string) => {
    const safeComment = comment.trim()
    const safeAuthor = authorName.trim()
    const existing = await MatchModel.findOne({ id: matchId }).lean<{ comments?: unknown } | null>()
    if (!existing) {
      return null
    }

    const nextComments = normalizeStoredComments(existing.comments)
    nextComments.push({
      id: crypto.randomUUID(),
      text: safeComment,
      authorName: safeAuthor || 'Unknown',
      authorAccountId,
      likes: 0,
      likedByAccountIds: [],
      createdAt: new Date().toISOString(),
      replies: [],
    })

    return MatchModel.findOneAndUpdate(
      { id: matchId },
      {
        $set: { comments: nextComments },
        $inc: { 'engagement.comments': 1 },
      },
      { returnDocument: 'after' },
    ).lean()
  },
  likeCommentOnMatch: async (matchId: string, commentId: string, accountId: string) => {
    const existing = await MatchModel.findOne({ id: matchId }).lean<{ comments?: unknown } | null>()
    if (!existing) {
      return { status: 'not-found' as const }
    }

    const comments = normalizeStoredComments(existing.comments)
    let touched = false
    let alreadyLiked = false

    const nextComments = comments.map((comment) => {
      if (comment.id === commentId) {
        if (comment.likedByAccountIds.includes(accountId)) {
          alreadyLiked = true
          return comment
        }

        touched = true
        return {
          ...comment,
          likes: comment.likes + 1,
          likedByAccountIds: [...comment.likedByAccountIds, accountId],
        }
      }

      const nextReplies = comment.replies.map((reply) => {
        if (reply.id !== commentId) {
          return reply
        }

        if (reply.likedByAccountIds.includes(accountId)) {
          alreadyLiked = true
          return reply
        }

        touched = true
        return {
          ...reply,
          likes: reply.likes + 1,
          likedByAccountIds: [...reply.likedByAccountIds, accountId],
        }
      })

      return nextReplies === comment.replies ? comment : { ...comment, replies: nextReplies }
    })

    if (alreadyLiked) {
      return { status: 'already-liked' as const }
    }

    if (!touched) {
      return { status: 'comment-not-found' as const }
    }

    const updated = await MatchModel.findOneAndUpdate(
      { id: matchId },
      { $set: { comments: nextComments } },
      { returnDocument: 'after' },
    ).lean()

    if (!updated) {
      return { status: 'not-found' as const }
    }

    return { status: 'updated' as const, match: updated }
  },
  unlikeCommentOnMatch: async (matchId: string, commentId: string, accountId: string) => {
    const existing = await MatchModel.findOne({ id: matchId }).lean<{ comments?: unknown } | null>()
    if (!existing) {
      return { status: 'not-found' as const }
    }

    const comments = normalizeStoredComments(existing.comments)
    let touched = false
    let notLiked = false

    const nextComments = comments.map((comment) => {
      if (comment.id === commentId) {
        if (!comment.likedByAccountIds.includes(accountId)) {
          notLiked = true
          return comment
        }

        touched = true
        return {
          ...comment,
          likes: Math.max(0, comment.likes - 1),
          likedByAccountIds: comment.likedByAccountIds.filter((id) => id !== accountId),
        }
      }

      const nextReplies = comment.replies.map((reply) => {
        if (reply.id !== commentId) {
          return reply
        }

        if (!reply.likedByAccountIds.includes(accountId)) {
          notLiked = true
          return reply
        }

        touched = true
        return {
          ...reply,
          likes: Math.max(0, reply.likes - 1),
          likedByAccountIds: reply.likedByAccountIds.filter((id) => id !== accountId),
        }
      })

      return nextReplies === comment.replies ? comment : { ...comment, replies: nextReplies }
    })

    if (notLiked) {
      return { status: 'not-liked' as const }
    }

    if (!touched) {
      return { status: 'comment-not-found' as const }
    }

    const updated = await MatchModel.findOneAndUpdate(
      { id: matchId },
      { $set: { comments: nextComments } },
      { returnDocument: 'after' },
    ).lean()

    if (!updated) {
      return { status: 'not-found' as const }
    }

    return { status: 'updated' as const, match: updated }
  },
  replyToMatchComment: async (matchId: string, commentId: string, comment: string, authorName: string, authorAccountId: string) => {
    const safeComment = comment.trim()
    const safeAuthor = authorName.trim()

    const existing = await MatchModel.findOne({ id: matchId }).lean<{ comments?: unknown } | null>()
    if (!existing) {
      return { status: 'not-found' as const }
    }

    const comments = normalizeStoredComments(existing.comments)
    let replied = false
    const parentAuthorAccountId = comments.find((entry) => entry.id === commentId)?.authorAccountId ?? ''

    const nextComments = comments.map((entry) => {
      if (entry.id !== commentId) {
        return entry
      }

      replied = true
      return {
        ...entry,
        replies: [
          ...entry.replies,
          {
            id: crypto.randomUUID(),
            text: safeComment,
            authorName: safeAuthor || 'Unknown',
            authorAccountId,
            likes: 0,
            likedByAccountIds: [],
            createdAt: new Date().toISOString(),
          },
        ],
      }
    })

    if (!replied) {
      return { status: 'comment-not-found' as const }
    }

    const updated = await MatchModel.findOneAndUpdate(
      { id: matchId },
      {
        $set: { comments: nextComments },
        $inc: { 'engagement.comments': 1 },
      },
      { returnDocument: 'after' },
    ).lean()

    if (!updated) {
      return { status: 'not-found' as const }
    }

    // Let the original commenter know someone replied to them.
    if (
      parentAuthorAccountId &&
      parentAuthorAccountId !== authorAccountId &&
      mongoose.isValidObjectId(parentAuthorAccountId)
    ) {
      const matchLabel = `${updated.homeTeam} vs ${updated.awayTeam}`
      await createNotification({
        accountId: parentAuthorAccountId,
        type: 'comment-reply',
        title: 'New reply to your comment',
        message: `${safeAuthor || 'Someone'} replied on ${matchLabel}: “${safeComment.slice(0, 140)}”`,
        relatedMatchId: matchId,
      })
    }

    return { status: 'updated' as const, match: updated }
  },
  rateMatch: async (matchId: string, rating: number, accountId: string) => {
    const match = await MatchModel.findOne({ id: matchId }).lean<
      | {
          ratedByAccountIds?: string[]
          engagement?: {
            rating?: number
            ratingCount?: number
          }
        }
      | null
    >()

    if (!match) {
      return { status: 'not-found' as const }
    }

    if ((match.ratedByAccountIds ?? []).includes(accountId)) {
      return { status: 'already-rated' as const }
    }

    const currentAverage = match.engagement?.rating ?? 0
    const currentCount = match.engagement?.ratingCount ?? 0
    const nextCount = currentCount + 1
    const nextAverage = (currentAverage * currentCount + rating) / nextCount

    const updated = await MatchModel.findOneAndUpdate(
      { id: matchId, ratedByAccountIds: { $ne: accountId } },
      {
        $set: {
          'engagement.rating': Number(nextAverage.toFixed(2)),
          'engagement.ratingCount': nextCount,
        },
        $addToSet: { ratedByAccountIds: accountId },
      },
      { returnDocument: 'after' },
    ).lean()

    if (!updated) {
      return { status: 'already-rated' as const }
    }

    return { status: 'updated' as const, match: updated }
  },
  deleteMatchForTeam: async (matchId: string, teamName: string) => {
    const result = await MatchModel.deleteOne({
      id: matchId,
      createdByTeam: teamName,
    })
    return result.deletedCount > 0
  },
  deleteMatch: async (matchId: string) => {
    const result = await MatchModel.deleteOne({ id: matchId })
    return result.deletedCount > 0
  },
  addFriendlyRequest: async (
    payload: {
    teamName: string
    contact: string
    preferredDate: string
    preferredTime: string
    location: string
    note: string
    sport?: string
    raceTo?: number
    opponentType?: 'team' | 'player'
    referee?: string
    },
    senderAccountId: string,
  ) => {
    const senderAccount = await AccountModel.findById(senderAccountId).lean<AccountDoc | null>()
    if (!senderAccount) {
      throw new Error('You need to be logged in to send a friendly request.')
    }

    const recipientTeamName = payload.teamName.trim()
    const opponentType = payload.opponentType === 'player' ? 'player' : 'team'
    // Individual sport: resolve the opponent player's account by name so the
    // request never lands on a club owner with the same name. Unregistered
    // players get a shareable invite link instead of an error.
    // Team request: it must reach a captain, TM or coach of the invited club.
    const recipientAccountId =
      opponentType === 'player'
        ? await store.getAccountIdByName(recipientTeamName)
        : await findTeamManagementAccountId(recipientTeamName)
    if (opponentType === 'team' && !recipientAccountId) {
      throw new Error(
        `${recipientTeamName} has no captain, TM or coach account yet, so the request cannot reach them.`,
      )
    }
    if (recipientAccountId && recipientAccountId === senderAccount._id.toString()) {
      throw new Error('You cannot send a friendly request to yourself — pick your opponent.')
    }
    const inviteToken = recipientAccountId ? undefined : makeInviteToken()

    // Individual challenges are billed as player vs player, so the requester is
    // the player themselves; club requests keep the club name.
    const senderTeam = (senderAccount.team ?? '').trim()
    const requesterLabel =
      opponentType === 'player'
        ? senderAccount.name.trim() || senderTeam || 'Kambumbu player'
        : senderTeam || senderAccount.name.trim()

    // One request per pair per slot, and nobody can be double booked.
    const friendlyDate = payload.preferredDate.trim()
    const friendlyTime = payload.preferredTime.trim()
    const duplicate = await FriendlyRequestModel.findOne({
      requesterAccountId: senderAccount._id,
      ...(recipientAccountId ? { recipientAccountId } : { recipientTeam: recipientTeamName }),
      preferredDate: friendlyDate,
      status: { $in: ['pending', 'accepted'] },
    }).lean<FriendlyRequestRecord | null>()
    if (duplicate && duplicate.preferredTime.slice(0, 5) === friendlyTime.slice(0, 5)) {
      throw new Error('You already sent this friendly request for that time — wait for a reply.')
    }

    const bookingConflict = await findBookingConflict({
      teamNames: [requesterLabel, recipientTeamName],
      kickoffIso: buildKickoffIso(friendlyDate, friendlyTime),
    })
    if (bookingConflict) {
      throw new Error(bookingConflict)
    }

    const refereeName = payload.referee?.trim() || ''
    const refereeAccount = refereeName
      ? await AccountModel.findOne({
          name: new RegExp(`^${refereeName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i'),
          role: 'referee',
        }).lean<AccountDoc | null>()
      : null

    const request = await FriendlyRequestModel.create({
      id: makeEntityId(),
      requesterAccountId: senderAccount._id,
      requesterName: senderAccount.name,
      requesterTeam: requesterLabel,
      recipientAccountId,
      recipientTeam: recipientTeamName,
      opponentType,
      inviteToken,
      contact: payload.contact,
      preferredDate: payload.preferredDate,
      preferredTime: payload.preferredTime,
      location: payload.location,
      note: payload.note,
      sport: payload.sport?.trim() || 'Football',
      raceTo: payload.raceTo ?? (payload.sport === 'Pool Table' ? 5 : undefined),
      referee: refereeName || undefined,
      refereeAccountId: refereeAccount?._id,
      status: 'pending',
      respondedAt: null,
    })

    if (refereeAccount) {
      await createNotification({
        accountId: refereeAccount._id.toString(),
        type: 'referee-booking',
        title: 'You have been booked as referee',
        message: `${senderAccount.name} booked you for ${requesterLabel} vs ${recipientTeamName} on ${payload.preferredDate} at ${payload.preferredTime}.`,
        relatedFriendlyRequestId: request.id,
      })
    }

    if (!refereeAccount) {
      const referees = await store.getReferees()
      for (const referee of referees) {
        await createNotification({
          accountId: referee.id,
          type: 'friendly-request',
          title: 'Referee wanted',
          message: `${requesterLabel} vs ${recipientTeamName} on ${payload.preferredDate} at ${payload.preferredTime} needs a referee.`,
          relatedFriendlyRequestId: request.id,
        })
      }
    }

    if (recipientAccountId) {
      // Club requests notify the whole management of the invited team so any
      // captain, TM or coach can respond; player challenges go to the player.
      const recipients =
        opponentType === 'player'
          ? await AccountModel.find({ _id: recipientAccountId }).lean<AccountDoc[]>()
          : await findTeamManagementAccounts(recipientTeamName)
      const senderLabel = senderAccount.name?.trim() || senderTeam || 'A Kambumbu player'
      const sportName = payload.sport?.trim() || 'Football'
      const raceSuffix = payload.raceTo ? ` (race to ${payload.raceTo})` : ''
      const slotLabel = formatFriendlySlot(payload.preferredDate, payload.preferredTime)
      const venueSuffix = payload.location?.trim() ? ` at ${payload.location.trim()}` : ''
      for (const recipient of recipients) {
        const recipientName = recipient.name?.trim() || recipientTeamName
        const message =
          opponentType === 'player'
            ? `Hi ${recipientName}, ${senderLabel} has challenged you to a ${sportName} match${raceSuffix} on ${slotLabel}${venueSuffix}.`
            : `Hi ${recipientName}, ${requesterLabel} has challenged ${recipientTeamName} to a ${sportName} friendly${raceSuffix} on ${slotLabel}${venueSuffix}.`
        await createNotification({
          accountId: recipient._id.toString(),
          type: 'friendly-request',
          title: opponentType === 'player' ? `New ${sportName} challenge` : `New ${sportName} friendly request`,
          message,
          relatedFriendlyRequestId: request.id,
        })
      }
    }

    return request.toObject()
  },
  respondToRefereeBooking: async (
    requestId: string,
    refereeAccountId: string,
    refereeName: string,
    status: 'accepted' | 'declined',
  ) => {
    const request = await FriendlyRequestModel.findOne({ id: requestId }).lean<FriendlyRequestRecord | null>()
    if (!request) {
      return { status: 'not-found' as const }
    }

    const linkedById = request.refereeAccountId?.toString() === refereeAccountId
    const linkedByName =
      Boolean(request.referee) &&
      request.referee!.trim().toLowerCase() === refereeName.trim().toLowerCase()
    if (!linkedById && !linkedByName) {
      return { status: 'forbidden' as const }
    }

    const updated = await FriendlyRequestModel.findOneAndUpdate(
      { id: requestId },
      { refereeStatus: status, refereeRespondedAt: new Date().toISOString() },
      { returnDocument: 'after' },
    ).lean<FriendlyRequestRecord | null>()

    if (!updated) {
      return { status: 'not-found' as const }
    }

    const message =
      status === 'accepted'
        ? `${refereeName} confirmed they will referee ${request.requesterTeam} vs ${request.recipientTeam} on ${request.preferredDate}.`
        : `${refereeName} can no longer referee ${request.requesterTeam} vs ${request.recipientTeam} on ${request.preferredDate}.`

    for (const accountId of [request.requesterAccountId, request.recipientAccountId]) {
      if (accountId && mongoose.isValidObjectId(accountId.toString())) {
        await createNotification({
          accountId: accountId.toString(),
          type: status === 'accepted' ? 'friendly-accepted' : 'friendly-declined',
          title: status === 'accepted' ? 'Referee confirmed' : 'Referee unavailable',
          message,
          relatedFriendlyRequestId: requestId,
        })
      }
    }

    return { status: 'updated' as const, booking: updated }
  },
  submitRefereeReport: async (
    requestId: string,
    refereeAccountId: string,
    refereeName: string,
    payload: { homeScore: number; awayScore: number; notes?: string },
  ) => {
    const request = await FriendlyRequestModel.findOne({ id: requestId }).lean<FriendlyRequestRecord | null>()
    if (!request) {
      return { status: 'not-found' as const }
    }

    const linkedById = request.refereeAccountId?.toString() === refereeAccountId
    const linkedByName =
      Boolean(request.referee) &&
      request.referee!.trim().toLowerCase() === refereeName.trim().toLowerCase()
    if (!linkedById && !linkedByName) {
      return { status: 'forbidden' as const }
    }

    const report = {
      homeScore: payload.homeScore,
      awayScore: payload.awayScore,
      notes: payload.notes?.trim() ?? '',
      createdAt: new Date().toISOString(),
    }

    const updated = await FriendlyRequestModel.findOneAndUpdate(
      { id: requestId },
      { report },
      { returnDocument: 'after' },
    ).lean<FriendlyRequestRecord | null>()

    if (!updated) {
      return { status: 'not-found' as const }
    }

    const result = await ResultModel.create({
      id: makeEntityId(),
      homeTeam: request.requesterTeam,
      awayTeam: request.recipientTeam,
      homeScore: report.homeScore,
      awayScore: report.awayScore,
      venue: request.location,
      playedOn: request.preferredDate,
      reportedBy: `${refereeName} (referee)`,
      engagement: { likes: 0, comments: 0, rating: 0, ratingCount: 0 },
    })

    for (const accountId of [request.requesterAccountId, request.recipientAccountId]) {
      if (accountId && mongoose.isValidObjectId(accountId.toString())) {
        await createNotification({
          accountId: accountId.toString(),
          type: 'friendly-accepted',
          title: 'Match report submitted',
          message: `${refereeName} reported ${request.requesterTeam} ${report.homeScore} - ${report.awayScore} ${request.recipientTeam}.`,
          relatedFriendlyRequestId: requestId,
        })
      }
    }

    return { status: 'updated' as const, booking: updated, result: result.toObject() }
  },
  acceptFriendlyRequest: async (requestId: string, ownerAccountId: string) => {
    const request = await FriendlyRequestModel.findOne({ id: requestId }).lean<FriendlyRequestRecord | null>()
    if (!request || !(await canRespondToFriendlyRequest(request, ownerAccountId))) {
      return null
    }

    // Refuse to confirm a friendly if either side is already booked elsewhere.
    // Checked before flipping the status so a conflicting request stays pending.
    const bookingConflict = await findBookingConflict({
      teamNames: [request.requesterTeam, request.recipientTeam],
      kickoffIso: buildKickoffIso(request.preferredDate, request.preferredTime),
      excludeRequestId: request.id,
    })
    if (bookingConflict) {
      return { status: 'conflict' as const, message: bookingConflict }
    }

    const updatedRequest = await FriendlyRequestModel.findOneAndUpdate(
      { id: requestId, status: 'pending' },
      {
        status: 'accepted',
        respondedAt: new Date().toISOString(),
      },
      { returnDocument: 'after' },
    ).lean<FriendlyRequestRecord | null>()

    if (!updatedRequest) {
      return null
    }

    const match = await createMatchFromFriendlyRequest(updatedRequest, ownerAccountId)

    await createNotification({
      accountId: updatedRequest.requesterAccountId.toString(),
      type: 'friendly-accepted',
      title: 'Friendly request accepted',
      message: `${updatedRequest.recipientTeam} accepted your friendly request. The match is now scheduled at ${updatedRequest.location}.`,
      relatedFriendlyRequestId: updatedRequest.id,
      relatedMatchId: match.id,
    })

    return { request: updatedRequest, match: match.toObject() }
  },
  getFriendlyRequestByToken: async (token: string) => {
    if (!token.trim()) {
      return null
    }
    return FriendlyRequestModel.findOne({ inviteToken: token.trim(), status: 'pending' }).lean<FriendlyRequestRecord | null>()
  },
  claimFriendlyInvite: async (token: string, accountId: string) => {
    const invite = await FriendlyRequestModel.findOne({ inviteToken: token.trim(), status: 'pending' }).lean<
      FriendlyRequestRecord | null
    >()
    if (!invite) {
      return { status: 'not-found' as const }
    }
    if (invite.recipientAccountId) {
      return { status: 'taken' as const }
    }

    const account = await AccountModel.findById(accountId).lean<AccountDoc | null>()
    if (!account) {
      return { status: 'unauthorized' as const }
    }
    if (invite.requesterAccountId.toString() === account._id.toString()) {
      return { status: 'self' as const }
    }

    // Team invites are club business: only a captain, TM or coach may accept.
    if ((invite.opponentType ?? 'team') === 'team' && (!isManagementRole(account.role) || !account.team?.trim())) {
      return { status: 'forbidden' as const }
    }

    const claimantTeam =
      invite.opponentType === 'player'
        ? account.name.trim()
        : account.team?.trim() || account.name.trim()
    const bookingConflict = await findBookingConflict({
      teamNames: [invite.requesterTeam, claimantTeam],
      kickoffIso: buildKickoffIso(invite.preferredDate, invite.preferredTime),
      excludeRequestId: invite.id,
    })
    if (bookingConflict) {
      return { status: 'conflict' as const, message: bookingConflict }
    }

    const updated = await FriendlyRequestModel.findOneAndUpdate(
      {
        id: invite.id,
        status: 'pending',
        $or: [{ recipientAccountId: { $exists: false } }, { recipientAccountId: null }],
      },
      {
        $set: {
          recipientAccountId: account._id,
          recipientTeam: claimantTeam,
          status: 'accepted',
          respondedAt: new Date().toISOString(),
        },
        $unset: { inviteToken: 1 },
      },
      { returnDocument: 'after' },
    ).lean<FriendlyRequestRecord | null>()
    if (!updated) {
      return { status: 'taken' as const }
    }

    const match = await createMatchFromFriendlyRequest(updated, accountId)
    await createNotification({
      accountId: invite.requesterAccountId.toString(),
      type: 'friendly-accepted',
      title: 'Friendly invite accepted',
      message: `${claimantTeam} accepted your friendly invite. The match is now scheduled at ${invite.location}.`,
      relatedFriendlyRequestId: invite.id,
      relatedMatchId: match.id,
    })

    return { status: 'ok' as const, request: updated, match: match.toObject() }
  },
  declineFriendlyRequest: async (requestId: string, ownerAccountId: string) => {
    const request = await FriendlyRequestModel.findOne({ id: requestId }).lean<FriendlyRequestRecord | null>()
    if (!request || !(await canRespondToFriendlyRequest(request, ownerAccountId))) {
      return null
    }

    const updatedRequest = await FriendlyRequestModel.findOneAndUpdate(
      { id: requestId, status: 'pending' },
      {
        status: 'declined',
        respondedAt: new Date().toISOString(),
      },
      { returnDocument: 'after' },
    ).lean<FriendlyRequestRecord | null>()

    if (!updatedRequest) {
      return null
    }

    await createNotification({
      accountId: updatedRequest.requesterAccountId.toString(),
      type: 'friendly-declined',
      title: 'Friendly request declined',
      message: `${updatedRequest.recipientTeam} declined your friendly request.`,
      relatedFriendlyRequestId: updatedRequest.id,
    })

    return updatedRequest
  },
  updateFriendlyRequestStatus: async (
    requestId: string,
    status: 'pending' | 'accepted' | 'declined',
    accountId: string,
  ) => {
    if (status === 'accepted') {
      const accepted = await store.acceptFriendlyRequest(requestId, accountId)
      return accepted && 'request' in accepted ? accepted.request : null
    }

    if (status === 'declined') {
      return store.declineFriendlyRequest(requestId, accountId)
    }

    // Re-open a request: the sender, or anyone who could have answered it,
    // may reset it back to pending.
    const request = await FriendlyRequestModel.findOne({ id: requestId }).lean<FriendlyRequestRecord | null>()
    if (!request) {
      return null
    }
    const isParticipant =
      request.requesterAccountId.toString() === accountId ||
      (await canRespondToFriendlyRequest(request, accountId))
    if (!isParticipant) {
      return null
    }

    return FriendlyRequestModel.findOneAndUpdate(
      { id: requestId },
      { status: 'pending', respondedAt: null },
      { returnDocument: 'after' },
    ).lean<FriendlyRequestRecord | null>()
  },
}
