import { useEffect, useMemo, useRef, useState } from 'react'
import { Alert, Box, Button, Card, CardContent, Chip, Dialog, DialogActions, DialogContent, DialogTitle, IconButton, MenuItem, Stack, TextField, Typography } from '@mui/material'
import FmdGoodOutlinedIcon from '@mui/icons-material/FmdGoodOutlined'
import SportsSoccerOutlinedIcon from '@mui/icons-material/SportsSoccerOutlined'
import DeleteOutlineRoundedIcon from '@mui/icons-material/DeleteOutlineRounded'
import FlagOutlinedIcon from '@mui/icons-material/FlagOutlined'
import { useAppData } from '../context/AppContext'
import type { MatchAnnouncement } from '../types'
import { api } from '../lib/api'
import { Link, useNavigate, useOutletContext, useSearchParams } from 'react-router-dom'
import { MatchEngagementPanel } from '../components/MatchEngagementPanel'
import { LiveMatchBanner } from '../components/LiveMatchBanner'
import { useAutoHide } from '../lib/useAutoHide'
import { getMatchRuntimeStatus, getMatchStatusLabel, hasRecordedScore } from '../lib/matchStatus'
import { useMatchClock } from '../lib/useMatchClock'
import { MatchForm } from '../components/MatchForm'
import { MatchSpotlight } from '../components/MatchSpotlight'
import { SportFilterBar } from '../components/SportFilterBar'
import {
  DEFAULT_RACE_TO,
  DEFAULT_SETS,
  RACE_TO_HINT,
  SET_OPTIONS,
  formatMatchLength,
  isRaceSport,
  isSetSport,
  isValidRaceTo,
  toDateTimeInputValue,
} from '../lib/matchFormat'
import { CardSkeleton } from '../components/LoadingSkeleton'

interface AuthOutletContext {
  loggedInUser: string | null
  loggedInRole: string | null
  loggedInAccountId: string | null
  loggedInTeam: string | null
  loggedInSports?: string[]
}

const HOME_MATCHES_PER_BATCH = 12

const formatDateTime = (value: string) =>
  new Date(value).toLocaleString([], {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  })


const statuses = ['All', 'Scheduled', 'Playing', 'Played']

export function HomePage() {
  useMatchClock()
  const navigate = useNavigate()
  const { matches, isLoading, updateMatch, removeMatch } = useAppData()
  const { loggedInTeam, loggedInAccountId, loggedInUser, loggedInRole, loggedInSports } = useOutletContext<AuthOutletContext>()
  const canModerateMatches = ['admin', 'superadmin'].includes((loggedInRole ?? '').trim().toLowerCase())
  const [selectedSport, setSelectedSport] = useState('All sports')
  const [selectedStatus, setSelectedStatus] = useState('All')
  const [showAnnounceForm, setShowAnnounceForm] = useState(false)
  const [onlyMySports, setOnlyMySports] = useState(false)
  const [visibleMatchCount, setVisibleMatchCount] = useState(HOME_MATCHES_PER_BATCH)
  const scrollContainerRef = useRef<HTMLDivElement | null>(null)
  const loadMoreSentinelRef = useRef<HTMLDivElement | null>(null)
  const [teamLogos, setTeamLogos] = useState<Record<string, string | undefined>>({})
  const [teamOptions, setTeamOptions] = useState<string[]>([])
  const [refereeOptions, setRefereeOptions] = useState<Array<{ id: string; name: string }>>([])
  const [groundOptions, setGroundOptions] = useState<string[]>([])
  const [announceMessage, setAnnounceMessage] = useState('')
  const [engagementMessage, setEngagementMessage] = useState('')
  const [reportMatchId, setReportMatchId] = useState<string | null>(null)
  const [reportReason, setReportReason] = useState('')
  const [isReporting, setIsReporting] = useState(false)
  const [editingMatch, setEditingMatch] = useState<MatchAnnouncement | null>(null)
  const [editKickoff, setEditKickoff] = useState('')
  const [editVenue, setEditVenue] = useState('')
  const [editDuration, setEditDuration] = useState('90')
  const [editRaceTo, setEditRaceTo] = useState(DEFAULT_RACE_TO)
  const [editSets, setEditSets] = useState(DEFAULT_SETS)
  const [editError, setEditError] = useState('')
  const [isSavingEdit, setIsSavingEdit] = useState(false)
  useAutoHide(announceMessage, () => setAnnounceMessage(''))
  useAutoHide(engagementMessage, () => setEngagementMessage(''))

  const normalizedRole = loggedInRole?.trim().toLowerCase() ?? ''
  // Open the account drawer straight on the right tab.
  const openAuthPanel = (view: 'login' | 'register') => {
    window.dispatchEvent(new CustomEvent('kambumbu:open-auth', { detail: { view } }))
  }
  // Team registration lives in the dashboard; guests are prompted to sign in there.
  const openTeamRegistration = () => {
    navigate('/team-dashboard?create=team')
  }
  const canCreateHere =
    Boolean(loggedInUser) &&
    (normalizedRole === 'tm' ||
      normalizedRole === 'coach' ||
      normalizedRole === 'captain' ||
      normalizedRole === 'admin' ||
      normalizedRole === 'superadmin')

  // Dashboard quick actions send people here as /?create=match — open the form.
  const [searchParams, setSearchParams] = useSearchParams()
  useEffect(() => {
    if (searchParams.get('create') !== 'match') {
      return
    }
    if (!loggedInUser && api.getToken()) {
      // Wait for the session restore so managers land with the form open.
      return
    }
    if (canCreateHere) {
      setShowAnnounceForm(true)
    }
    setSearchParams({}, { replace: true })
  }, [searchParams, setSearchParams, loggedInUser, canCreateHere])

  useEffect(() => {
    const loadReferees = async () => {
      try {
        const response = await api.getReferees()
        setRefereeOptions(response.referees)
      } catch {
        setRefereeOptions([])
      }
    }

    void loadReferees()
  }, [])

  useEffect(() => {
    const loadTeams = async () => {
      try {
        const response = await api.getTeams()
        const nextLogos: Record<string, string | undefined> = {}
        for (const team of response.teams) {
          nextLogos[team.name] = team.logoUrl
        }
        setTeamLogos(nextLogos)
        setTeamOptions(response.teams.map((team) => team.name))
      } catch {
        setTeamLogos({})
        setTeamOptions([])
      }
    }

    const loadGrounds = async () => {
      try {
        const response = await api.getGrounds()
        setGroundOptions(response.grounds)
      } catch {
        setGroundOptions([])
      }
    }

    void loadTeams()
    void loadGrounds()
  }, [])

  const getTeamLogo = useMemo(() => {
    return (teamName: string) => teamLogos[teamName]
  }, [teamLogos])

  const handleLike = async (matchId: string, like: boolean): Promise<boolean> => {
    const token = api.getToken()
    if (!token) {
      setEngagementMessage('Please log in to like matches.')
      return false
    }

    try {
      const updatedMatch = like ? await api.likeMatch(matchId, token) : await api.unlikeMatch(matchId, token)
      updateMatch(updatedMatch)
      setEngagementMessage(like ? 'Match liked!' : 'Match unliked.')
      return true
    } catch (error) {
      setEngagementMessage(error instanceof Error ? error.message : 'Failed to update like.')
      return false
    }
  }

  const handleComment = async (matchId: string, comment: string): Promise<boolean> => {
    const token = api.getToken()
    if (!token) {
      setEngagementMessage('Please log in to comment.')
      return false
    }

    try {
      const updatedMatch = await api.commentOnMatch(matchId, comment, token)
      updateMatch(updatedMatch)
      setEngagementMessage('Comment added!')
      return true
    } catch (error) {
      setEngagementMessage(error instanceof Error ? error.message : 'Failed to add comment.')
      return false
    }
  }

  const handleCommentLike = async (matchId: string, commentId: string, like: boolean): Promise<boolean> => {
    const token = api.getToken()
    if (!token) {
      setEngagementMessage('Please log in to like comments.')
      return false
    }

    try {
      const updatedMatch = like
        ? await api.likeMatchComment(matchId, commentId, token)
        : await api.unlikeMatchComment(matchId, commentId, token)
      updateMatch(updatedMatch)
      return true
    } catch (error) {
      setEngagementMessage(error instanceof Error ? error.message : 'Failed to update like.')
      return false
    }
  }

  const handleCommentReply = async (matchId: string, commentId: string, replyText: string): Promise<boolean> => {
    const token = api.getToken()
    if (!token) {
      setEngagementMessage('Please log in to reply.')
      return false
    }

    try {
      const updatedMatch = await api.replyToMatchComment(matchId, commentId, replyText, token)
      updateMatch(updatedMatch)
      setEngagementMessage('Reply added!')
      return true
    } catch (error) {
      setEngagementMessage(error instanceof Error ? error.message : 'Failed to add reply.')
      return false
    }
  }

  const handleRate = async (matchId: string, rating: number): Promise<boolean> => {
    const token = api.getToken()
    if (!token) {
      setEngagementMessage('Please log in to rate matches.')
      return false
    }

    try {
      const updatedMatch = await api.rateMatch(matchId, rating, token)
      updateMatch(updatedMatch)
      setEngagementMessage('Match rated!')
      return true
    } catch (error) {
      setEngagementMessage(error instanceof Error ? error.message : 'Failed to rate match.')
      return false
    }
  }

  const canEditMatch = (match: MatchAnnouncement) => {
    if (!loggedInUser) {
      return false
    }
    const role = (loggedInRole ?? '').trim().toLowerCase()
    const isCreator = Boolean(loggedInAccountId) && match.createdByAccountId === loggedInAccountId
    // Played matches are locked for everyone except the person who created them.
    if (
      !isCreator &&
      getMatchRuntimeStatus(match.kickoff, match.durationMinutes, match.homeScore, match.awayScore) === 'finished'
    ) {
      return false
    }
    const isManager = ['tm', 'coach', 'captain', 'admin', 'superadmin'].includes(role)
    const isParticipant =
      Boolean(loggedInTeam) && [match.homeTeam, match.awayTeam].includes(loggedInTeam as string)
    return isCreator || (isManager && isParticipant) || role === 'superadmin' || role === 'admin'
  }

  const openMatchEditor = (match: MatchAnnouncement) => {
    setEditingMatch(match)
    setEditKickoff(toDateTimeInputValue(match.kickoff))
    setEditVenue(match.venue)
    const duration = Number(match.durationMinutes)
    setEditDuration(String(duration > 0 ? duration : 90))
    setEditRaceTo(match.raceTo ?? DEFAULT_RACE_TO)
    setEditSets(match.sets && match.sets > 0 ? match.sets : DEFAULT_SETS)
    setEditError('')
  }

  const handleSaveMatch = async () => {
    if (!editingMatch) {
      return
    }
    const token = api.getToken()
    if (!token) {
      setEditError('Please log in again.')
      return
    }
    const isCreator = Boolean(loggedInAccountId) && editingMatch.createdByAccountId === loggedInAccountId
    const kickoffUnchanged =
      editKickoff === toDateTimeInputValue(editingMatch.kickoff)
    if (new Date(editKickoff).getTime() <= Date.now() && !(isCreator && kickoffUnchanged)) {
      setEditError('Pick a kickoff time in the future.')
      return
    }
    if (
      !isCreator &&
      getMatchRuntimeStatus(
        editingMatch.kickoff,
        editingMatch.durationMinutes,
        editingMatch.homeScore,
        editingMatch.awayScore,
      ) === 'finished'
    ) {
      setEditError('This match has already been played — only its creator can still edit it.')
      return
    }

    const raceMatch = editingMatch ? isRaceSport(editingMatch.sport) : false
    const setsMatch = editingMatch ? isSetSport(editingMatch.sport) : false
    if (raceMatch && !isValidRaceTo(editRaceTo)) {
      setEditError('Enter an odd number of racks (1, 3, 5 … 15).')
      return
    }
    const durationValue = Number(editDuration)
    if (!raceMatch && !setsMatch && (!Number.isFinite(durationValue) || durationValue < 20 || durationValue > 240)) {
      setEditError('Enter a match duration between 20 and 240 minutes.')
      return
    }

    setIsSavingEdit(true)
    setEditError('')
    try {
      const updated = await api.updateMatchDetails(
        editingMatch.id,
        {
          kickoff: new Date(editKickoff).toISOString(),
          venue: editVenue,
          ...(raceMatch
            ? { raceTo: editRaceTo, durationMinutes: editingMatch.durationMinutes ?? 90 }
            : setsMatch
              ? { sets: editSets, durationMinutes: editingMatch.durationMinutes ?? 90 }
              : { durationMinutes: Number(editDuration) }),
        },
        token,
      )
      updateMatch(updated)
      setEngagementMessage('Match updated — the other team has been notified.')
      setEditingMatch(null)
    } catch (error) {
      setEditError(error instanceof Error ? error.message : 'Could not update that match.')
    } finally {
      setIsSavingEdit(false)
    }
  }

  const handleSubmitReport = async () => {
    if (!reportMatchId) {
      return
    }

    const token = api.getToken()
    if (!token) {
      setEngagementMessage('Log in to report content.')
      return
    }

    setIsReporting(true)
    try {
      await api.submitReport({ matchId: reportMatchId, reason: reportReason }, token)
      setEngagementMessage('Thanks — a moderator will review this.')
      setReportMatchId(null)
      setReportReason('')
    } catch (error) {
      setEngagementMessage(error instanceof Error ? error.message : 'Could not send that report.')
    } finally {
      setIsReporting(false)
    }
  }

  const handleDeleteMatch = async (matchId: string) => {
    const token = api.getToken()
    if (!token) {
      setEngagementMessage('Please log in to delete matches.')
      return
    }

    if (!window.confirm('Delete this match? This cannot be undone.')) {
      return
    }

    try {
      await api.deleteMatch(matchId, token)
      removeMatch(matchId)
      setEngagementMessage('Match deleted.')
    } catch (error) {
      setEngagementMessage(error instanceof Error ? error.message : 'Failed to delete match.')
    }
  }

  const mySports = loggedInSports ?? []
  const filteredMatches = matches.filter((match) => {
    if (onlyMySports && mySports.length > 0 && !mySports.includes(match.sport)) {
      return false
    }
    const sportMatch = selectedSport === 'All sports' || match.sport === selectedSport
    const runtimeStatus = getMatchRuntimeStatus(match.kickoff, match.durationMinutes, match.homeScore, match.awayScore)

    if (selectedStatus === 'All') {
      return sportMatch
    }

    if (selectedStatus === 'Scheduled') {
      return sportMatch && runtimeStatus === 'scheduled'
    }

    if (selectedStatus === 'Playing') {
      return sportMatch && runtimeStatus === 'playing'
    }

    if (selectedStatus === 'Played') {
      return sportMatch && runtimeStatus === 'finished'
    }

    if (selectedStatus === 'Tournament') {
      return false
    }

    return sportMatch && match.category === selectedStatus
  })

  const visibleMatches = filteredMatches.slice(0, visibleMatchCount)
  const hasMoreMatches = visibleMatchCount < filteredMatches.length

  useEffect(() => {
    setVisibleMatchCount(HOME_MATCHES_PER_BATCH)
  }, [selectedSport, selectedStatus, onlyMySports])

  useEffect(() => {
    if (isLoading || !hasMoreMatches || !loadMoreSentinelRef.current || !scrollContainerRef.current) {
      return
    }
    // Load the next four rows only when the current four-row batch is scrolled
    // to the bottom of the home feed.
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setVisibleMatchCount((prev) =>
            Math.min(prev + HOME_MATCHES_PER_BATCH, filteredMatches.length),
          )
        }
      },
      { root: scrollContainerRef.current, threshold: 0.01 },
    )
    observer.observe(loadMoreSentinelRef.current)
    return () => observer.disconnect()
  }, [hasMoreMatches, isLoading, filteredMatches.length, visibleMatchCount])

  return (
    <Stack
      ref={scrollContainerRef}
      spacing={3.25}
      onScroll={(event) => {
        window.dispatchEvent(
          new CustomEvent('kambumbu:inner-scroll', {
            detail: { y: event.currentTarget.scrollTop },
          }),
        )
      }}
      sx={{
        width: '100%',
        flex: 1,
        minHeight: 0,
        height: '100%',
        overflowY: 'auto',
        overflowX: 'hidden',
        WebkitOverflowScrolling: 'touch',
        pr: { xs: 0.4, sm: 0.8 },
      }}
    >
  
      {engagementMessage && (
        <Alert severity="info" onClose={() => setEngagementMessage('')}>
          {engagementMessage}
        </Alert>
      )}

      <MatchSpotlight
        matches={matches}
        teamLogos={teamLogos}
        isGuest={!loggedInUser}
        canCreateMatch={canCreateHere}
        onCreateMatch={() => setShowAnnounceForm(true)}
        onLogin={() => openAuthPanel('login')}
        onRegister={openTeamRegistration}
      />

      <Box>
        <Typography
          sx={{ fontSize: '0.54rem', letterSpacing: '0.14em', fontWeight: 800, color: '#5f6a84' }}
        >
          MATCH CENTRE
        </Typography>
        <Typography
          sx={{
            fontSize: { xs: '1.05rem', md: '1.2rem' },
            fontWeight: 800,
            lineHeight: 1.15,
            letterSpacing: '-0.02em',
            mt: 0.2,
          }}
        >
          Matches
        </Typography>
        <Typography sx={{ fontSize: '0.76rem', color: 'text.secondary', mt: 0.3, maxWidth: 640 }}>
          Live scores, upcoming kickoffs and completed games from teams across the community.
        </Typography>
      </Box>

      {loggedInUser && !loggedInTeam && (
        <Alert
          severity="info"
          action={
            canCreateHere ? (
              <Button
                component={Link}
                to="/team-dashboard?create=team"
                color="inherit"
                size="small"
                sx={{ fontWeight: 800, whiteSpace: 'nowrap' }}
              >
                Register your team
              </Button>
            ) : undefined
          }
        >
          You&apos;re signed in, but you don&apos;t have a team yet
          {canCreateHere ? ' — set one up to create matches, request friendlies and enter tournaments.' : '.'}
        </Alert>
      )}

      {canCreateHere && showAnnounceForm && (
        <Card variant="outlined">
          <CardContent>
              <Typography variant="h6" sx={{ fontWeight: 800 }}>
                Create a match
              </Typography>
              <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>
                Home team: {loggedInTeam || 'Not set'}
              </Typography>

              <MatchForm
                homeTeam={loggedInTeam}
                teamOptions={teamOptions}
                groundOptions={groundOptions}
                refereeOptions={refereeOptions}
                onCreated={(created) => {
                  updateMatch(created)
                  setShowAnnounceForm(false)
                  setEngagementMessage(
                    created.status === 'pending'
                      ? `Invitation sent to ${created.awayTeam} — the fixture is confirmed when they accept.`
                      : 'Match created.',
                  )
                  navigate('/')
                  window.scrollTo({ top: 0, behavior: 'smooth' })
                }}
              />
          </CardContent>
        </Card>
      )}

      {canCreateHere && (
        <Stack direction="row" sx={{ justifyContent: 'flex-end' }}>
          <Button
            variant="contained"
            onClick={() => setShowAnnounceForm((prev) => !prev)}
            sx={{ fontWeight: 800 }}
          >
            {showAnnounceForm ? 'Close match form' : '+ Create match'}
          </Button>
        </Stack>
      )}

      <SportFilterBar selected={selectedSport} onSelect={setSelectedSport} />

      {mySports.length > 0 && (
        <Stack direction="row" spacing={0.8} sx={{ alignItems: 'center', mb: 0.4 }}>
          <Chip
            size="small"
            label={onlyMySports ? 'My sports only' : 'My sports'}
            color={onlyMySports ? 'primary' : 'default'}
            variant={onlyMySports ? 'filled' : 'outlined'}
            onClick={() => setOnlyMySports((prev) => !prev)}
          />
          <Typography sx={{ fontSize: '0.66rem', color: 'text.secondary' }}>
            {mySports.join(' · ')}
          </Typography>
        </Stack>
      )}

      <Stack direction="row" spacing={0.9} aria-label="Match filters" sx={{ flexWrap: 'wrap' }}>
        {statuses.map((status) => (
          <Chip
            key={status}
            label={status}
            clickable
            size="small"
            color={status === selectedStatus ? 'primary' : 'default'}
            onClick={() => setSelectedStatus(status)}
            sx={
              status === selectedStatus
                ? { color: '#07111f', fontWeight: 700, px: 0.2 }
                : { borderColor: 'rgba(159,176,201,0.2)', color: 'text.secondary', px: 0.2 }
            }
            variant={status === selectedStatus ? 'filled' : 'outlined'}
          />
        ))}
      </Stack>

      <Dialog open={Boolean(editingMatch)} onClose={() => setEditingMatch(null)} fullWidth maxWidth="xs">
        <DialogTitle sx={{ fontSize: '0.95rem', fontWeight: 800 }}>
          Edit {editingMatch?.homeTeam} vs {editingMatch?.awayTeam}
        </DialogTitle>
        <DialogContent>
          <Stack spacing={1.3} sx={{ mt: 0.5 }}>
            <TextField
              label="Kickoff"
              type="datetime-local"
              size="small"
              value={editKickoff}
              onChange={(event) => setEditKickoff(event.target.value)}
              slotProps={{
                inputLabel: { shrink: true },
                htmlInput: { min: toDateTimeInputValue(new Date()) },
              }}
            />
            <TextField
              label="Venue"
              size="small"
              value={editVenue}
              onChange={(event) => setEditVenue(event.target.value)}
            />
            {isRaceSport(editingMatch?.sport) ? (
              <TextField
                label="Race to (racks)"
                type="number"
                size="small"
                value={editRaceTo === 0 ? '' : editRaceTo}
                onChange={(event) => setEditRaceTo(event.target.value === '' ? 0 : Number(event.target.value))}
                slotProps={{ htmlInput: { min: 1, max: 15, step: 2, inputMode: 'numeric' } }}
                helperText={RACE_TO_HINT}
              />
            ) : isSetSport(editingMatch?.sport) ? (
              <TextField
                select
                label="Sets"
                size="small"
                value={String(editSets)}
                onChange={(event) => setEditSets(Number(event.target.value))}
                helperText="Decided over sets, not time."
              >
                {SET_OPTIONS.map((option) => (
                  <MenuItem key={option} value={String(option)}>
                    {option} {option === 1 ? 'set' : 'sets'}
                  </MenuItem>
                ))}
              </TextField>
            ) : (
              <TextField
                label="Duration (min)"
                type="number"
                size="small"
                value={editDuration}
                onChange={(event) => setEditDuration(event.target.value)}
                slotProps={{ htmlInput: { min: 20, max: 240, step: 5 } }}
              />
            )}
            <Typography sx={{ fontSize: '0.68rem', color: 'text.secondary' }}>
              Saving notifies the other team about the change.
            </Typography>
            {editError && (
              <Alert severity="error" sx={{ fontSize: '0.74rem', py: 0.3 }}>
                {editError}
              </Alert>
            )}
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button size="small" onClick={() => setEditingMatch(null)}>
            Cancel
          </Button>
          <Button size="small" variant="contained" onClick={() => void handleSaveMatch()} disabled={isSavingEdit}>
            {isSavingEdit ? 'Saving…' : 'Save changes'}
          </Button>
        </DialogActions>
      </Dialog>

      <Dialog open={Boolean(reportMatchId)} onClose={() => setReportMatchId(null)} fullWidth maxWidth="xs">
        <DialogTitle sx={{ fontSize: '0.92rem', fontWeight: 800 }}>Report content</DialogTitle>
        <DialogContent>
          <TextField
            autoFocus
            fullWidth
            multiline
            rows={3}
            label="What is wrong?"
            value={reportReason}
            onChange={(event) => setReportReason(event.target.value)}
            sx={{ mt: 0.5 }}
          />
        </DialogContent>
        <DialogActions>
          <Button size="small" onClick={() => setReportMatchId(null)}>
            Cancel
          </Button>
          <Button
            size="small"
            variant="contained"
            disabled={isReporting || !reportReason.trim()}
            onClick={() => void handleSubmitReport()}
          >
            {isReporting ? 'Sending…' : 'Send report'}
          </Button>
        </DialogActions>
      </Dialog>

      {isLoading && <CardSkeleton count={3} />}

      {!isLoading && filteredMatches.length === 0 && (
        <Box sx={{ minWidth: 0 }}>
        <Card
          variant="outlined"
          sx={{
            // Full-bleed on phones, matching the spotlight banner.
            ml: { md: 0, xs: '-16px', sm: '-16px' },
            mr: { md: 0, xs: '-16px', sm: '-16px' },
            width: { md: '100%', xs: 'calc(100% + 32px)', sm: 'calc(100% + 32px)' },
            borderRadius: { xs: 0, md: 2.2 },
            borderStyle: 'dashed',
            borderColor: 'rgba(76,227,163,0.3)',
            bgcolor: 'rgba(76,227,163,0.03)',
          }}
        >
          <CardContent sx={{ py: { xs: 3.5, md: 5 }, px: 2.5, textAlign: 'center' }}>
            <Box
              sx={{
                width: 56,
                height: 56,
                borderRadius: '50%',
                mx: 'auto',
                mb: 1.5,
                display: 'grid',
                placeItems: 'center',
                bgcolor: 'rgba(76,227,163,0.12)',
                border: '1px solid rgba(76,227,163,0.35)',
                color: 'primary.main',
              }}
            >
              <SportsSoccerOutlinedIcon sx={{ fontSize: '1.6rem' }} />
            </Box>
            <Typography sx={{ fontWeight: 800, fontSize: { xs: '0.95rem', md: '1.05rem' }, mb: 0.6 }}>
              {matches.length === 0 ? 'No matches on the board yet' : 'Nothing matches this filter'}
            </Typography>
            <Typography
              sx={{ color: 'text.secondary', fontSize: { xs: '0.78rem', md: '0.84rem' }, maxWidth: 470, mx: 'auto', mb: 2 }}
            >
              {matches.length === 0
                ? loggedInUser
                  ? 'Post the first fixture — pick an opponent, a ground and a kickoff, and it shows up here for everyone.'
                  : 'Matches appear here as soon as teams post them. Find a team to follow, or sign in to put the first fixture on the board.'
                : 'No matches match the sport and status you picked. Try another filter, or create a match.'}
            </Typography>
            <Stack
              direction={{ xs: 'column', sm: 'row' }}
              spacing={1}
              sx={{ justifyContent: 'center', alignItems: 'center' }}
            >
              {canCreateHere ? (
                <Button variant="contained" onClick={() => setShowAnnounceForm(true)} sx={{ fontSize: '0.78rem' }}>
                  Create a match
                </Button>
              ) : (
                <Button component={Link} to="/team" variant="contained" sx={{ fontSize: '0.78rem' }}>
                  Find a team
                </Button>
              )}
              <Button component={Link} to="/friendlies" variant="text" sx={{ fontSize: '0.78rem' }}>
                See friendlies
              </Button>
            </Stack>
          </CardContent>
        </Card>
        </Box>
      )}

      <Box sx={{ display: 'grid', gap: 1.2, gridTemplateColumns: { xs: '1fr', md: 'repeat(3, 1fr)' } }}>
        {!isLoading && visibleMatches.map((match) => {
          const runtimeStatus = getMatchRuntimeStatus(match.kickoff, match.durationMinutes, match.homeScore, match.awayScore)
          const isPendingInvite = match.status === 'pending'
          const isDeclinedInvite = match.status === 'declined'
          const statusLabel = isPendingInvite
            ? 'Awaiting reply'
            : isDeclinedInvite
              ? 'Declined'
              : getMatchStatusLabel(runtimeStatus)
          const firstCommentText = match.comments.find(
            (entry) => typeof entry.text === 'string' && entry.text.trim().length > 0,
          )?.text
          return (
            <Card
              key={match.id}
              variant="outlined"
              onClick={() => {
                if (canEditMatch(match)) {
                  openMatchEditor(match)
                }
              }}
              sx={{
                borderRadius: 2.3,
                cursor: canEditMatch(match) ? 'pointer' : 'default',
                transition: 'border-color 120ms ease',
                overflow: 'hidden',
                '&:hover': canEditMatch(match) ? { borderColor: 'rgba(76,227,163,0.5)' } : undefined,
              }}
            >
              {runtimeStatus === 'playing' &&
                match.status !== 'postponed' &&
                match.status !== 'pending' &&
                match.status !== 'declined' && (
                <LiveMatchBanner label={`${match.homeTeam} vs ${match.awayTeam} is live now`} />
              )}
              <CardContent sx={{ p: 2.3, '&:last-child': { pb: 2.3 } }}>
                <Stack direction="row" sx={{ mb: 1.5, justifyContent: 'space-between', alignItems: 'center' }}>
                  <Typography
                    variant="overline"
                    sx={{ color: 'text.secondary', letterSpacing: '0.12em', fontWeight: 800 }}
                  >
                    {match.sport} · {match.category}
                  </Typography>
                  <Stack direction="row" spacing={0.6} sx={{ alignItems: 'center' }}>
                    {loggedInUser && (
                      <IconButton
                        size="small"
                        aria-label={`Report ${match.homeTeam} vs ${match.awayTeam}`}
                        onClick={(event) => {
                          event.stopPropagation()
                          setReportMatchId(match.id)
                          setReportReason('')
                        }}
                      >
                        <FlagOutlinedIcon sx={{ fontSize: '0.95rem' }} />
                      </IconButton>
                    )}
                    {canModerateMatches && (
                      <IconButton
                        size="small"
                        color="error"
                        aria-label={`Delete ${match.homeTeam} vs ${match.awayTeam}`}
                        onClick={(event) => {
                          event.stopPropagation()
                          void handleDeleteMatch(match.id)
                        }}
                      >
                        <DeleteOutlineRoundedIcon fontSize="small" />
                      </IconButton>
                    )}
                    <Chip
                      label={statusLabel}
                      size="small"
                      color={runtimeStatus === 'finished' && !isPendingInvite && !isDeclinedInvite ? 'primary' : 'default'}
                      sx={
                        isPendingInvite
                          ? { bgcolor: 'rgba(244,184,79,0.16)', color: '#f4b84f', fontWeight: 700 }
                          : isDeclinedInvite
                            ? { bgcolor: 'rgba(241,111,119,0.16)', color: '#f16f77', fontWeight: 700 }
                            : runtimeStatus === 'finished'
                              ? { color: '#07111f', fontWeight: 700 }
                              : { bgcolor: 'rgba(159,176,201,0.12)', color: 'text.secondary' }
                      }
                    />
                  </Stack>
                </Stack>

                <Stack direction="row" sx={{ alignItems: 'center', justifyContent: 'space-between' }}>
                  <Stack direction="row" spacing={1} sx={{ alignItems: 'center', minWidth: 0 }}>
                    {getTeamLogo(match.homeTeam) ? (
                      <Box
                        component="img"
                        src={getTeamLogo(match.homeTeam)}
                        alt={`${match.homeTeam} logo`}
                        sx={{ width: 36, height: 36, borderRadius: '50%', objectFit: 'cover', border: '1px solid rgba(159,176,201,0.28)' }}
                    />
                  ) : (
                    <Box
                      sx={{
                        width: 36,
                        height: 36,
                        borderRadius: '50%',
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        bgcolor: 'rgba(76,227,163,0.12)',
                        color: 'primary.main',
                        fontSize: 14,
                        fontWeight: 800,
                        flexShrink: 0,
                      }}
                    >
                      {match.homeTeam.charAt(0).toUpperCase()}
                    </Box>
                  )}
                  <Typography sx={{ fontWeight: 800, fontSize: '0.82rem' }}>
                    {match.homeTeam}
                  </Typography>
                </Stack>
                <Typography sx={{ color: 'primary.main', fontWeight: 800, fontSize: '1.05rem', px: 1 }}>
                  {hasRecordedScore(match.homeScore, match.awayScore)
                    ? `${match.homeScore} - ${match.awayScore}`
                    : runtimeStatus === 'playing'
                      ? 'live'
                      : 'vs'}
                </Typography>
                <Stack direction="row" spacing={1} sx={{ alignItems: 'center', justifyContent: 'flex-end', minWidth: 0 }}>
                  <Typography sx={{ fontWeight: 800, fontSize: '0.82rem', textAlign: 'right' }}>
                    {match.awayTeam}
                  </Typography>
                  {getTeamLogo(match.awayTeam) ? (
                    <Box
                      component="img"
                      src={getTeamLogo(match.awayTeam)}
                      alt={`${match.awayTeam} logo`}
                      sx={{ width: 36, height: 36, borderRadius: '50%', objectFit: 'cover', border: '1px solid rgba(159,176,201,0.28)' }}
                    />
                  ) : (
                    <Box
                      sx={{
                        width: 36,
                        height: 36,
                        borderRadius: '50%',
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        bgcolor: 'rgba(76,227,163,0.12)',
                        color: 'primary.main',
                        fontSize: 14,
                        fontWeight: 800,
                        flexShrink: 0,
                      }}
                    >
                      {match.awayTeam.charAt(0).toUpperCase()}
                    </Box>
                  )}
                </Stack>
              </Stack>

              <Stack direction="row" spacing={1.2} sx={{ mt: 1.2, color: '#7f8da4', alignItems: 'center' }}>
                <Typography variant="body2">{formatDateTime(match.kickoff)}</Typography>
                <Stack direction="row" spacing={0.4} sx={{ alignItems: 'center' }}>
                  <FmdGoodOutlinedIcon sx={{ fontSize: 14 }} />
                  <Typography variant="body2">{match.venue}</Typography>
                </Stack>
                {formatMatchLength(match) ? (
                  <Typography variant="body2">• {formatMatchLength(match)}</Typography>
                ) : null}
              </Stack>

              {match.lineups && match.lineups.length > 0 && Date.now() >= new Date(match.kickoff).getTime() && (
                <Box
                  sx={{
                    mt: 1,
                    p: 1,
                    borderRadius: 1.2,
                    bgcolor: 'rgba(137,151,178,0.08)',
                    display: 'grid',
                    gap: 0.5,
                  }}
                >
                  {match.lineups.map((lineup) => (
                    <Box key={`${match.id}-lineup-${lineup.team}`}>
                      <Typography sx={{ fontSize: '0.68rem', fontWeight: 800, color: 'text.secondary', letterSpacing: '0.04em' }}>
                        {lineup.team} · {lineup.format}-a-side lineup
                      </Typography>
                      <Typography sx={{ fontSize: '0.72rem', color: 'text.secondary' }}>
                        <strong>Starters:</strong>{' '}
                        {lineup.starters
                          .map((player) => (player.number !== undefined ? `${player.name} (#${player.number})` : player.name))
                          .join(', ')}
                      </Typography>
                      {lineup.substitutes.length > 0 && (
                        <Typography sx={{ fontSize: '0.72rem', color: 'text.secondary' }}>
                          <strong>Subs:</strong>{' '}
                          {lineup.substitutes
                            .map((player) => (player.number !== undefined ? `${player.name} (#${player.number})` : player.name))
                            .join(', ')}
                        </Typography>
                      )}
                    </Box>
                  ))}
                </Box>
              )}

              {firstCommentText ? (
                <Typography variant="body2" color="text.secondary" sx={{ mt: 0.9 }}>
                  {firstCommentText}
                </Typography>
              ) : null}

              <MatchEngagementPanel
                match={match}
                canInteract={Boolean(loggedInUser && loggedInAccountId)}
                onLike={handleLike}
                onComment={handleComment}
                onCommentLike={handleCommentLike}
                onCommentReply={handleCommentReply}
                onRate={handleRate}
              />
            </CardContent>
          </Card>
          )
        })}
      </Box>

      {!isLoading && hasMoreMatches && (
        <Box ref={loadMoreSentinelRef} sx={{ height: 8, flexShrink: 0 }} />
      )}
    </Stack>
  )
}
