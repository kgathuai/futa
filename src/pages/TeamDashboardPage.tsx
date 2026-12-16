import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { Alert, Autocomplete, Avatar, Box, Button, Card, CardContent, Chip, Dialog, DialogActions, DialogContent, DialogTitle, IconButton, MenuItem, Stack, TextField, Typography } from '@mui/material'
import { Link, useLocation, useNavigate, useOutletContext } from 'react-router-dom'
import EditOutlinedIcon from '@mui/icons-material/EditOutlined'
import GroupsOutlinedIcon from '@mui/icons-material/GroupsOutlined'
import DeleteOutlineRoundedIcon from '@mui/icons-material/DeleteOutlineRounded'
import ChevronLeftRoundedIcon from '@mui/icons-material/ChevronLeftRounded'
import ChevronRightRoundedIcon from '@mui/icons-material/ChevronRightRounded'
import FilterAltOutlinedIcon from '@mui/icons-material/FilterAltOutlined'
import SwapVertOutlinedIcon from '@mui/icons-material/SwapVertOutlined'
import CalendarMonthOutlinedIcon from '@mui/icons-material/CalendarMonthOutlined'
import IosShareOutlinedIcon from '@mui/icons-material/IosShareOutlined'
import WorkspacePremiumOutlinedIcon from '@mui/icons-material/WorkspacePremiumOutlined'
import EmojiEventsOutlinedIcon from '@mui/icons-material/EmojiEventsOutlined'
import MilitaryTechOutlinedIcon from '@mui/icons-material/MilitaryTechOutlined'
import StarRoundedIcon from '@mui/icons-material/StarRounded'
import LightbulbOutlinedIcon from '@mui/icons-material/LightbulbOutlined'
import { useAppData } from '../context/AppContext'
import { api } from '../lib/api'
import type { FriendlyRequest, MatchAnnouncement, Player, RescheduleRequest, TournamentItem, TournamentStatus } from '../types'
import { useAutoHide } from '../lib/useAutoHide'
import { getTournamentStatus } from '../lib/tournamentStatus'
import { getMatchRuntimeStatus, getMatchStatusLabel } from '../lib/matchStatus'
import { useMatchClock } from '../lib/useMatchClock'
import { RowSkeleton } from '../components/LoadingSkeleton'
import { LiveMatchBanner } from '../components/LiveMatchBanner'
import { TeamMembersDialog } from '../components/TeamMembersDialog'
import { MatchLineupDialog } from '../components/MatchLineupDialog'
import { KENYAN_PHONE_HINT, validateTeamContact } from '../lib/phone'
import { KENYA_COUNTIES } from '../lib/kenyaCounties'
import { isIndividualSport } from '../lib/sports'
import {
  DEFAULT_RACE_TO,
  DEFAULT_SETS,
  RACE_TO_HINT,
  SET_OPTIONS,
  isRaceSport,
  isSetSport,
  isValidRaceTo,
  toDateTimeInputValue,
} from '../lib/matchFormat'

interface AuthOutletContext {
  loggedInUser: string | null
  loggedInRole: string | null
  loggedInAccountId: string | null
  loggedInTeam: string | null
}

type CreateFormKey = 'match' | 'friendly' | 'team' | 'result' | 'tournament' | 'manage'

interface GoalDraft {
  id: string
  team: string
  scorer: string
  assist: string
}

const sports: MatchAnnouncement['sport'][] = ['Football', 'Handball', 'Volleyball', 'Basketball', 'Rugby', 'Tennis', 'Paddle Tennis', 'Table Tennis', 'Pool Table']
const bookingsPageSize = 5

const formatPeriod = (startDate: string, endDate: string) => {
  const start = new Date(startDate)
  const end = new Date(endDate)

  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
    return `${startDate} - ${endDate}`
  }

  const formattedStart = start.toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' })
  const formattedEnd = end.toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' })
  return `${formattedStart} - ${formattedEnd}`
}

export function TeamDashboardPage() {
  useMatchClock()
  const { loggedInUser, loggedInRole, loggedInAccountId, loggedInTeam } = useOutletContext<AuthOutletContext>()
  const { team, createTeam, refreshTeam, addResultReport, friendlies, updateMatch } = useAppData()
  const location = useLocation()
  const navigate = useNavigate()

  const [myMatches, setMyMatches] = useState<MatchAnnouncement[]>([])
  const [loadingMyMatches, setLoadingMyMatches] = useState(false)

  const [teamOptions, setTeamOptions] = useState<{ name: string; logoUrl?: string }[]>([])
  const [groundOptions, setGroundOptions] = useState<string[]>([])
  const [selectedRegisteredTeam, setSelectedRegisteredTeam] = useState('')
  const [followedTeams, setFollowedTeams] = useState<string[]>([])

  const [globalMessage, setGlobalMessage] = useState('')
  const [globalError, setGlobalError] = useState('')
  useAutoHide(globalMessage, () => setGlobalMessage(''))
  useAutoHide(globalError, () => setGlobalError(''))
  const [showSignedIn, setShowSignedIn] = useState(true)
  useAutoHide(loggedInUser ?? '', () => setShowSignedIn(false))
  const [openCreateForm, setOpenCreateForm] = useState<CreateFormKey | null>(null)
  const [membersOpen, setMembersOpen] = useState(false)
  const [lineupMatchId, setLineupMatchId] = useState<string | null>(null)

  const [awayTeam, setAwayTeam] = useState('')
  const [intraSquad, setIntraSquad] = useState(false)
  const [matchReferee, setMatchReferee] = useState('')
  const [venue, setVenue] = useState('')
  const [kickoff, setKickoff] = useState('')
  const [durationMinutes, setDurationMinutes] = useState(90)
  const [matchRaceTo, setMatchRaceTo] = useState(DEFAULT_RACE_TO)
  const [matchSets, setMatchSets] = useState(DEFAULT_SETS)
  const [category, setCategory] = useState<MatchAnnouncement['category']>('League')
  const [sport, setSport] = useState<MatchAnnouncement['sport']>('Football')
  const [comment, setComment] = useState('')

  const [friendlyTeamName, setFriendlyTeamName] = useState('')
  const [friendlyContact, setFriendlyContact] = useState('')
  const [friendlyPreferredDate, setFriendlyPreferredDate] = useState('')
  const [friendlyPreferredTime, setFriendlyPreferredTime] = useState('')
  const [friendlyLocation, setFriendlyLocation] = useState('')
  const [friendlyReferee, setFriendlyReferee] = useState('')
  const [friendlySport, setFriendlySport] = useState('Football')
  const [friendlyRaceTo, setFriendlyRaceTo] = useState(DEFAULT_RACE_TO)
  const [sportTeamNames, setSportTeamNames] = useState<string[]>([])
  const [opponentType, setOpponentType] = useState<'team' | 'player'>('team')
  const [poolPlayers, setPoolPlayers] = useState<Array<{ id: string; name: string }>>([])
  const [poolOpponent, setPoolOpponent] = useState('')
  const [refereeOptions, setRefereeOptions] = useState<{ id: string; name: string }[]>([])
  const [squad, setSquad] = useState<Player[]>([])
  const [eventDrafts, setEventDrafts] = useState<Record<string, { type: 'goal' | 'yellow' | 'red' | 'sub'; player: string; minute: string }>>({})
  const [rescheduleDrafts, setRescheduleDrafts] = useState<Record<string, string>>({})
  const [pendingReschedules, setPendingReschedules] = useState<Record<string, RescheduleRequest | null>>({})
  const [newPlayerName, setNewPlayerName] = useState('')
  const [newPlayerNumber, setNewPlayerNumber] = useState('')
  const [newPlayerPosition, setNewPlayerPosition] = useState('')
  const [squadMessage, setSquadMessage] = useState('')
  const [friendlyNote, setFriendlyNote] = useState('')

  const [teamName, setTeamName] = useState(team.name)
  const [county, setCounty] = useState(team.county)
  const [homeGround, setHomeGround] = useState(team.homeGround)
  const [teamPhone, setTeamPhone] = useState(team.phone ?? '')

  const [resultHomeTeam, setResultHomeTeam] = useState('')
  const [resultAwayTeam, setResultAwayTeam] = useState('')
  const [resultHomeScore, setResultHomeScore] = useState<number>(0)
  const [resultAwayScore, setResultAwayScore] = useState<number>(0)
  const [resultVenue, setResultVenue] = useState('')
  const [resultPlayedOn, setResultPlayedOn] = useState('')
  const [resultReportedBy, setResultReportedBy] = useState('')

  const [tournaments, setTournaments] = useState<TournamentItem[]>([])
  const [statusClock, setStatusClock] = useState(Date.now())
  const [dashboardFriendlies, setDashboardFriendlies] = useState<FriendlyRequest[]>([])
  const [tournamentName, setTournamentName] = useState('')
  const [tournamentSport, setTournamentSport] = useState<MatchAnnouncement['sport']>('Football')
  const [tournamentFormat, setTournamentFormat] = useState('Knockout')
  const [tournamentVenue, setTournamentVenue] = useState('')
  const [tournamentStartDate, setTournamentStartDate] = useState('')
  const [tournamentEndDate, setTournamentEndDate] = useState('')
  const [tournamentStatus, setTournamentStatus] = useState<TournamentStatus>('upcoming')
  const [tournamentType, setTournamentType] = useState<'open' | 'closed'>('open')
  const [tournamentMaxTeams, setTournamentMaxTeams] = useState<number | ''>(8)
  const [tournamentTeams, setTournamentTeams] = useState<string[]>([])
  const [selectedBookingStatusFilter, setSelectedBookingStatusFilter] = useState<'all' | 'accepted' | 'pending' | 'declined'>('all')
  const [bookingSortDirection, setBookingSortDirection] = useState<'desc' | 'asc'>('desc')
  const [currentBookingPage, setCurrentBookingPage] = useState(1)
  const [selectedBookingForDetails, setSelectedBookingForDetails] = useState<string | null>(null)
  const [showMatchHistory, setShowMatchHistory] = useState(false)

  const [editingKickoffByMatchId, setEditingKickoffByMatchId] = useState<Record<string, string>>({})
  const [editingHomeScoreByMatchId, setEditingHomeScoreByMatchId] = useState<Record<string, number>>({})
  const [editingAwayScoreByMatchId, setEditingAwayScoreByMatchId] = useState<Record<string, number>>({})
  const [editingGoalsByMatchId, setEditingGoalsByMatchId] = useState<Record<string, GoalDraft[]>>({})

  const normalizedRole = loggedInRole?.trim().toLowerCase() ?? ''
  const isManagementRole =
    normalizedRole === 'tm' ||
    normalizedRole === 'coach' ||
    normalizedRole === 'captain' ||
    normalizedRole === 'admin' ||
    normalizedRole === 'superadmin'
  const canAccessDashboard = Boolean(loggedInUser && isManagementRole)
  const canCreateTeam = Boolean(loggedInUser && isManagementRole)
  const canCreateMatches = Boolean(loggedInUser && isManagementRole)

  const teamNames = useMemo(() => teamOptions.map((option) => option.name), [teamOptions])
  const engagedFriendlies = useMemo(() => {
    const matchesAccount = (friendly: FriendlyRequest) => {
      if (!loggedInAccountId) {
        return false
      }

      return (
        String(friendly.requesterAccountId) === String(loggedInAccountId) ||
        String(friendly.recipientAccountId) === String(loggedInAccountId)
      )
    }

    if (loggedInAccountId) {
      return dashboardFriendlies.filter((friendly) => matchesAccount(friendly))
    }

    if (loggedInTeam) {
      return dashboardFriendlies.filter(
        (friendly) =>
          friendly.requesterTeam === loggedInTeam || friendly.recipientTeam === loggedInTeam,
      )
    }

    return []
  }, [dashboardFriendlies, loggedInAccountId, loggedInTeam])
  const filteredBookingFriendlies = useMemo(() => {
    if (selectedBookingStatusFilter === 'all') {
      return engagedFriendlies
    }

    return engagedFriendlies.filter((friendly) => friendly.status === selectedBookingStatusFilter)
  }, [engagedFriendlies, selectedBookingStatusFilter])
  const sortedBookingFriendlies = useMemo(() => {
    const list = [...filteredBookingFriendlies]
    list.sort((a, b) => {
      const dateA = new Date(`${a.preferredDate}T${a.preferredTime || '00:00'}`).getTime()
      const dateB = new Date(`${b.preferredDate}T${b.preferredTime || '00:00'}`).getTime()
      return bookingSortDirection === 'asc' ? dateA - dateB : dateB - dateA
    })
    return list
  }, [bookingSortDirection, filteredBookingFriendlies])
  const bookingTotalPages = Math.max(1, Math.ceil(sortedBookingFriendlies.length / bookingsPageSize))
  const pagedBookingFriendlies = useMemo(() => {
    const start = (currentBookingPage - 1) * bookingsPageSize
    return sortedBookingFriendlies.slice(start, start + bookingsPageSize)
  }, [currentBookingPage, sortedBookingFriendlies])
  const bookingRangeStart = sortedBookingFriendlies.length === 0 ? 0 : (currentBookingPage - 1) * bookingsPageSize + 1
  const bookingRangeEnd = Math.min(currentBookingPage * bookingsPageSize, sortedBookingFriendlies.length)
  const featuredFriendly = sortedBookingFriendlies[0]
  const acceptedBookingsCount = sortedBookingFriendlies.filter((item) => item.status === 'accepted').length
  const declinedBookingsCount = sortedBookingFriendlies.filter((item) => item.status === 'declined').length
  const playedBookingsCount = acceptedBookingsCount + declinedBookingsCount
  const bookingsWinRate = playedBookingsCount === 0 ? 0 : Math.round((acceptedBookingsCount / playedBookingsCount) * 100)
  const scheduledRuntimeMatches = useMemo(
    () => myMatches.filter((match) => getMatchRuntimeStatus(match.kickoff, match.durationMinutes, match.homeScore, match.awayScore) === 'scheduled'),
    [myMatches],
  )
  const playingRuntimeMatches = useMemo(
    () => myMatches.filter((match) => getMatchRuntimeStatus(match.kickoff, match.durationMinutes, match.homeScore, match.awayScore) === 'playing'),
    [myMatches],
  )
  const finishedRuntimeMatches = useMemo(
    () => myMatches.filter((match) => getMatchRuntimeStatus(match.kickoff, match.durationMinutes, match.homeScore, match.awayScore) === 'finished'),
    [myMatches],
  )
  const engagedTournaments = useMemo(() => {
    if (!loggedInTeam) {
      return []
    }

    return tournaments.map((tournament) => ({
      ...tournament,
      status: getTournamentStatus(tournament, statusClock),
    })).filter(
      (tournament) =>
        tournament.ownerTeam === loggedInTeam ||
        tournament.registeredTeams.includes(loggedInTeam),
    )
  }, [loggedInTeam, statusClock, tournaments])

  useEffect(() => {
    const timer = window.setInterval(() => setStatusClock(Date.now()), 60_000)
    return () => window.clearInterval(timer)
  }, [])

  useEffect(() => {
    setTeamName(team.name)
    setCounty(team.county)
    setHomeGround(team.homeGround)
    setTeamPhone(team.phone ?? '')
  }, [team])

  useEffect(() => {
    const loadOptions = async () => {
      try {
        const [teamResponse, groundResponse] = await Promise.all([api.getTeams(), api.getGrounds()])
        setTeamOptions(teamResponse.teams)
        setGroundOptions(groundResponse.grounds)
      } catch {
        setGlobalError('Failed to load teams and grounds from backend.')
      }
    }

    void loadOptions()
  }, [])

  const loadMyMatches = async () => {
    const token = api.getToken()
    if (!token) {
      return
    }

    setLoadingMyMatches(true)
    try {
      const matches = await api.getMyMatches(token)
      setMyMatches(matches)

      void Promise.all(
        matches.map((match) =>
          api
            .getReschedule(match.id)
            .then((response) => [match.id, response.request] as const)
            .catch(() => [match.id, null] as const),
        ),
      ).then((entries) => {
        setPendingReschedules(Object.fromEntries(entries.filter(([, request]) => request !== null)))
      })
      setEditingKickoffByMatchId(
        Object.fromEntries(matches.map((match) => [match.id, match.kickoff.slice(0, 16)])),
      )
      setEditingHomeScoreByMatchId(
        Object.fromEntries(matches.map((match) => [match.id, match.homeScore ?? 0])),
      )
      setEditingAwayScoreByMatchId(
        Object.fromEntries(matches.map((match) => [match.id, match.awayScore ?? 0])),
      )
      setEditingGoalsByMatchId(
        Object.fromEntries(
          matches.map((match) => [
            match.id,
            (match.goals ?? []).map((goal) => ({
              id: goal.id,
              team: goal.team,
              scorer: goal.scorer,
              assist: goal.assist ?? '',
            })),
          ]),
        ),
      )
    } catch (error) {
      setGlobalError(error instanceof Error ? error.message : 'Failed to load your matches.')
    } finally {
      setLoadingMyMatches(false)
    }
  }

  useEffect(() => {
    void loadMyMatches()
  }, [])

  useEffect(() => {
    const token = api.getToken()
    if (!token || canAccessDashboard) {
      return
    }
    api
      .getFollowedTeams(token)
      .then((response) => setFollowedTeams(response.teams))
      .catch(() => {
        // Following is optional; the team list still works without it.
      })
  }, [canAccessDashboard])

  useEffect(() => {
    if (!loggedInTeam) {
      setSquad([])
      return
    }

    let active = true
    void api
      .getSquad(loggedInTeam)
      .then((response) => {
        if (active) {
          setSquad(response.squad)
        }
      })
      .catch(() => {
        if (active) {
          setSquad([])
        }
      })

    return () => {
      active = false
    }
  }, [loggedInTeam])

  useEffect(() => {
    let active = true
    void api
      .getTeams(friendlySport)
      .then((response) => {
        if (active) {
          setSportTeamNames(response.teams.map((team) => team.name))
        }
      })
      .catch(() => undefined)
    return () => {
      active = false
    }
  }, [friendlySport])

  useEffect(() => {
    if (!isIndividualSport(friendlySport)) {
      setOpponentType('team')
      return
    }
    let active = true
    void api
      .getPlayersBySport(friendlySport)
      .then((response) => {
        if (active) {
          setPoolPlayers(response.players)
        }
      })
      .catch(() => undefined)
    return () => {
      active = false
    }
  }, [friendlySport])

  useEffect(() => {
    const loadReferees = async () => {
      try {
        const response = await api.getReferees()
        setRefereeOptions(response.referees)
      } catch {
        // Keep the booking form usable when the referee directory is unavailable.
      }
    }

    void loadReferees()
  }, [])

  useEffect(() => {
    const loadTournaments = async () => {
      try {
        const response = await api.getTournaments()
        setTournaments(response)
      } catch {
        // Keep dashboard usable even when tournaments API is unavailable.
      }
    }

    void loadTournaments()
  }, [])

  useEffect(() => {
    setDashboardFriendlies(friendlies)
  }, [friendlies])

  useEffect(() => {
    setCurrentBookingPage((prev) => Math.min(prev, bookingTotalPages))
  }, [bookingTotalPages])

  useEffect(() => {
    const params = new URLSearchParams(location.search)
    const requested = params.get('create')
    const allowed = ['match', 'friendly', 'team', 'result', 'tournament', 'manage'] as const
    if (requested && (allowed as readonly string[]).includes(requested)) {
      setOpenCreateForm(requested as (typeof allowed)[number])
      window.scrollTo({ top: 0, behavior: 'smooth' })
    }
    // Team-join notifications land straight on the members list.
    if (params.get('members') === '1') {
      setMembersOpen(true)
    }
  }, [location.search])

  if (!canAccessDashboard) {
    const openAuth = (view: 'login' | 'register') => {
      window.dispatchEvent(new CustomEvent('kambumbu:open-auth', { detail: { view, role: 'TM' } }))
    }

    return (
      <Card variant="outlined" sx={{ maxWidth: 680, mx: 'auto', mt: { xs: 1, md: 3 }, borderRadius: 2.4 }}>
        <CardContent sx={{ p: { xs: 2.4, md: 3.2 } }}>
          <Typography sx={{ fontSize: '0.56rem', letterSpacing: '0.16em', fontWeight: 800, color: 'primary.main' }}>
            TEAM REGISTRATION
          </Typography>
          <Typography sx={{ mt: 0.6, fontSize: { xs: '1.35rem', md: '1.7rem' }, fontWeight: 800, lineHeight: 1.15 }}>
            Register your team
          </Typography>
          <Typography sx={{ mt: 1, color: 'text.secondary', fontSize: '0.92rem', lineHeight: 1.6 }}>
            {loggedInUser
              ? 'Only a captain, TM or coach can register a club. If you run this team, update your role from your account, or ask your manager to add you.'
              : 'Create a team-manager account (TM, coach or captain) and you will land straight back on the team registration form.'}
          </Typography>
          {loggedInUser && (
            <Box sx={{ mt: 2, p: 1.6, borderRadius: 2, border: '1px solid rgba(137,151,178,0.24)' }}>
              <Typography sx={{ fontSize: '0.72rem', letterSpacing: '0.12em', fontWeight: 800, color: 'primary.main' }}>
                YOUR TEAM OR TEAM YOU SUPPORT
              </Typography>
              <Typography sx={{ mt: 0.5, color: 'text.secondary', fontSize: '0.84rem', lineHeight: 1.5 }}>
                Select a registered team you play for or support. Your account will follow it for updates.
              </Typography>
              {teamOptions.length === 0 ? (
                <Typography sx={{ mt: 1, color: 'text.secondary', fontSize: '0.84rem' }}>
                  No registered teams yet.
                </Typography>
              ) : (
                <Stack direction="row" spacing={0.8} useFlexGap sx={{ mt: 1.1, flexWrap: 'wrap', rowGap: 0.8 }}>
                  {teamOptions.map((option) => {
                    const supporting = followedTeams.some(
                      (name) => name.toLowerCase() === option.name.toLowerCase(),
                    )
                    return (
                      <Button
                        key={option.name}
                        size="small"
                        variant={supporting ? 'contained' : 'outlined'}
                        onClick={() => void handleToggleSupportTeam(option.name, supporting)}
                        sx={{ fontWeight: 700, textTransform: 'none' }}
                      >
                        {supporting ? `✓ ${option.name}` : option.name}
                      </Button>
                    )
                  })}
                </Stack>
              )}
            </Box>
          )}
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.2} sx={{ mt: 2.2 }}>
            {loggedInUser ? (
              <Button component={Link} to="/team" variant="contained" sx={{ fontWeight: 800 }}>
                Browse teams
              </Button>
            ) : (
              <>
                <Button variant="contained" onClick={() => openAuth('register')} sx={{ fontWeight: 800 }}>
                  Create manager account
                </Button>
                <Button variant="outlined" onClick={() => openAuth('login')} sx={{ fontWeight: 800 }}>
                  Log in
                </Button>
              </>
            )}
            <Button component={Link} to="/" variant="text" sx={{ fontWeight: 700 }}>
              Back home
            </Button>
          </Stack>
        </CardContent>
      </Card>
    )
  }

  const handleCreateMatch = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!canCreateMatches) {
      setGlobalError('Only TM, Coach, or captain can create matches.')
      return
    }

    const token = api.getToken()
    if (!token) {
      setGlobalError('Please log in before creating a match.')
      return
    }

    if (isRaceSport(sport) && !isValidRaceTo(matchRaceTo)) {
      setGlobalError('Enter an odd number of racks (1, 3, 5 … 15).')
      return
    }

    try {
      await api.createMatch(
        {
          awayTeam: intraSquad ? `${loggedInTeam ?? ''} B` : awayTeam,
          venue,
          kickoff: new Date(kickoff).toISOString(),
          durationMinutes: isRaceSport(sport) || isSetSport(sport) ? 90 : durationMinutes,
          raceTo: isRaceSport(sport) ? matchRaceTo : undefined,
          sets: isSetSport(sport) ? matchSets : undefined,
          category,
          sport,
          comment,
          referee: matchReferee || undefined,
          intraSquad,
        },
        token,
      )
      setAwayTeam('')
      setIntraSquad(false)
      setMatchReferee('')
      setVenue('')
      setKickoff('')
      setDurationMinutes(90)
      setMatchRaceTo(DEFAULT_RACE_TO)
      setCategory('League')
      setSport('Football')
      setComment('')
      setOpenCreateForm(null)
      setGlobalError('')
      setGlobalMessage('Match created successfully.')
      await loadMyMatches()
      navigate('/')
      window.scrollTo({ top: 0, behavior: 'smooth' })
    } catch (error) {
      setGlobalError(error instanceof Error ? error.message : 'Failed to create match.')
    }
  }

  const handleCreateFriendly = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!canCreateMatches) {
      setGlobalError('Only TM, Coach, or captain can send friendly requests.')
      return
    }

    const token = api.getToken()
    if (!token) {
      setGlobalError('Please log in before sending a friendly request.')
      return
    }

    if (isRaceSport(friendlySport) && !isValidRaceTo(friendlyRaceTo)) {
      setGlobalError('Enter an odd number of racks (1, 3, 5 … 15).')
      return
    }

    const challengingPlayer = isIndividualSport(friendlySport) && opponentType === 'player'
    const opponentName = (challengingPlayer ? poolOpponent : friendlyTeamName).trim()
    if (!opponentName) {
      setGlobalError(
        challengingPlayer
          ? `No ${friendlySport} players are registered yet — switch the opponent to Team, or ask a player to sign up first.`
          : 'Pick the team you want to challenge.',
      )
      return
    }
    if (!friendlyPreferredDate || !friendlyPreferredTime) {
      setGlobalError('Pick the date and time for the friendly.')
      return
    }
    if (!friendlyLocation.trim()) {
      setGlobalError('Pick the venue for the friendly.')
      return
    }
    if (!friendlyNote.trim()) {
      setGlobalError('Add a short note for the request.')
      return
    }

    const contactCheck = validateTeamContact(friendlyContact)
    if (!contactCheck.ok) {
      setGlobalError(contactCheck.error ?? 'Enter a valid contact.')
      return
    }

    try {
      await api.createFriendlyRequest(
        {
          teamName: opponentName,
          contact: contactCheck.value,
          preferredDate: friendlyPreferredDate,
          preferredTime: friendlyPreferredTime,
          location: friendlyLocation,
          note: friendlyNote,
          sport: friendlySport,
          raceTo: isRaceSport(friendlySport) ? friendlyRaceTo : undefined,
          opponentType: isIndividualSport(friendlySport) ? opponentType : 'team',
          referee: friendlyReferee,
        },
        token,
      )
      setFriendlyTeamName('')
      setFriendlyContact('')
      setFriendlyPreferredDate('')
      setFriendlyPreferredTime('')
      setFriendlyLocation('')
      setFriendlyReferee('')
      setFriendlyNote('')
      setOpenCreateForm(null)
      setGlobalError('')
      setGlobalMessage('Friendly request sent.')
      navigate('/')
      window.scrollTo({ top: 0, behavior: 'smooth' })
    } catch (error) {
      setGlobalError(error instanceof Error ? error.message : 'Failed to create friendly request.')
    }
  }

  async function handleToggleSupportTeam(teamName: string, supporting: boolean) {
    const token = api.getToken()
    if (!token) {
      setGlobalError('Please log in to support a team.')
      return
    }
    try {
      if (supporting) {
        await api.unfollowTeam(teamName, token)
        setFollowedTeams((prev) => prev.filter((name) => name.toLowerCase() !== teamName.toLowerCase()))
      } else {
        await api.followTeam(teamName, token)
        setFollowedTeams((prev) => [...prev, teamName])
      }
      setGlobalError('')
    } catch (error) {
      setGlobalError(error instanceof Error ? error.message : 'Could not update that team.')
    }
  }

  const handleSelectRegisteredTeam = async () => {
    const token = api.getToken()
    if (!token || !selectedRegisteredTeam) {
      return
    }
    try {
      const response = await api.selectTeam(selectedRegisteredTeam, token)
      setTeamName(response.team.name)
      setCounty(response.team.county)
      setHomeGround(response.team.homeGround)
      setTeamPhone(response.team.phone ?? '')
      setSelectedRegisteredTeam('')
      setGlobalError('')
      setGlobalMessage(
        `You are now an official of ${response.team.name}. Update the team details below.`,
      )
      await refreshTeam()
    } catch (error) {
      setGlobalError(error instanceof Error ? error.message : 'Could not select that team.')
    }
  }

  const handleSaveTeam = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()

    if (!canCreateTeam) {
      setGlobalError('Only TM, Coach, captain, or an admin can create a team.')
      return
    }

    // Only bounce home for a brand-new team — editing a profile should stay put.
    const wasNewTeam = !team.name?.trim()

    try {
      await createTeam({
        name: teamName,
        county,
        homeGround,
        phone: teamPhone.trim() || undefined,
      })
      setOpenCreateForm(null)
      setGlobalError('')
      setGlobalMessage('Team saved successfully.')
      if (wasNewTeam) {
        navigate('/')
      window.scrollTo({ top: 0, behavior: 'smooth' })
      }
    } catch (error) {
      setGlobalError(error instanceof Error ? error.message : 'Failed to save team.')
    }
  }

  const handleCreateResult = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()

    try {
      await addResultReport({
        homeTeam: resultHomeTeam,
        awayTeam: resultAwayTeam,
        homeScore: resultHomeScore,
        awayScore: resultAwayScore,
        venue: resultVenue,
        playedOn: resultPlayedOn,
        reportedBy: resultReportedBy,
      })
      setResultHomeTeam('')
      setResultAwayTeam('')
      setResultHomeScore(0)
      setResultAwayScore(0)
      setResultVenue('')
      setResultPlayedOn('')
      setResultReportedBy('')
      setOpenCreateForm(null)
      setGlobalError('')
      setGlobalMessage('Result submitted successfully.')
      navigate('/')
      window.scrollTo({ top: 0, behavior: 'smooth' })
    } catch (error) {
      setGlobalError(error instanceof Error ? error.message : 'Failed to submit result.')
    }
  }

  const handleCreateTournament = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()

    const safeName = tournamentName.trim()
    const safeVenue = tournamentVenue.trim()

    if (!safeName || !safeVenue || !tournamentStartDate || !tournamentEndDate) {
      setGlobalError('Please complete all required tournament fields.')
      return
    }

    if (new Date(tournamentEndDate).getTime() < new Date(tournamentStartDate).getTime()) {
      setGlobalError('End date must be on or after start date.')
      return
    }

    const maxTeams = tournamentMaxTeams === '' ? undefined : Number(tournamentMaxTeams)
    if (tournamentType === 'open' && (maxTeams === undefined || maxTeams < 2)) {
      setGlobalError('Open tournaments need a team limit of at least 2.')
      return
    }

    if (maxTeams !== undefined && (!Number.isInteger(maxTeams) || maxTeams < 2)) {
      setGlobalError('Max teams must be a whole number of 2 or more.')
      return
    }

    const selectedTeams = tournamentTeams

    if (tournamentType === 'closed' && selectedTeams.length < 2) {
      setGlobalError('Pick at least 2 participating teams for a closed tournament.')
      return
    }

    if (maxTeams !== undefined && selectedTeams.length > maxTeams) {
      setGlobalError(`This tournament allows at most ${maxTeams} teams.`)
      return
    }

    const token = api.getToken()
    if (!token) {
      setGlobalError('Please log in before creating a tournament.')
      return
    }

    const createdTournament: TournamentItem = {
      id: `temp-${Date.now()}`,
      sport: tournamentSport,
      format: tournamentFormat.trim(),
      name: safeName,
      period: formatPeriod(tournamentStartDate, tournamentEndDate),
      venue: safeVenue,
      status: tournamentStatus,
      type: tournamentType,
      ownerTeam: loggedInTeam ?? '',
      registeredTeams: selectedTeams,
      maxTeams,
    }

    try {
      const savedTournament = await api.createTournament(
        {
          sport: createdTournament.sport,
          format: createdTournament.format,
          name: createdTournament.name,
          period: createdTournament.period,
          startDate: tournamentStartDate,
          endDate: tournamentEndDate,
          venue: createdTournament.venue,
          status: createdTournament.status,
          type: createdTournament.type,
          registeredTeams: createdTournament.registeredTeams,
          maxTeams,
        },
        token,
      )
      setTournaments((prev) => [savedTournament, ...prev])
    } catch (error) {
      setGlobalError(error instanceof Error ? error.message : 'Failed to create tournament.')
      return
    }

    setTournamentName('')
    setTournamentSport('Football')
    setTournamentFormat('Knockout')
    setTournamentVenue('')
    setTournamentStartDate('')
    setTournamentEndDate('')
    setTournamentStatus('upcoming')
    setTournamentType('open')
    setTournamentMaxTeams(8)
    setTournamentTeams([])
    setOpenCreateForm(null)
    setGlobalError('')
    setGlobalMessage('Tournament created successfully.')
    navigate('/')
      window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  const handleKickoffUpdate = async (matchId: string) => {
    const token = api.getToken()
    if (!token) {
      setGlobalError('Please log in to update kickoff.')
      return
    }

    const kickoffValue = editingKickoffByMatchId[matchId]
    if (!kickoffValue) {
      setGlobalError('Kickoff is required.')
      return
    }

    try {
      await api.updateMatchKickoff(matchId, new Date(kickoffValue).toISOString(), token)
      setGlobalError('')
      setGlobalMessage('Kickoff updated.')
      await loadMyMatches()
    } catch (error) {
      setGlobalError(error instanceof Error ? error.message : 'Failed to update kickoff.')
    }
  }

  const handleScoreUpdate = async (matchId: string) => {
    const token = api.getToken()
    if (!token) {
      setGlobalError('Please log in to update score.')
      return
    }

    const goals = (editingGoalsByMatchId[matchId] ?? [])
      .map((goal) => ({
        team: goal.team,
        scorer: goal.scorer.trim(),
        assist: goal.assist.trim() || undefined,
      }))
      .filter((goal) => goal.scorer)

    try {
      await api.updateMatchScore(
        matchId,
        editingHomeScoreByMatchId[matchId] ?? 0,
        editingAwayScoreByMatchId[matchId] ?? 0,
        goals,
        token,
      )
      setGlobalError('')
      setGlobalMessage('Score updated.')
      await loadMyMatches()
    } catch (error) {
      setGlobalError(error instanceof Error ? error.message : 'Failed to update score.')
    }
  }

  const handleAddPlayer = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const token = api.getToken()
    if (!token || !loggedInTeam) {
      setSquadMessage('Log in with a team account to manage the squad.')
      return
    }

    const name = newPlayerName.trim()
    if (!name) {
      setSquadMessage('Enter the player name.')
      return
    }

    try {
      const response = await api.addPlayer(
        {
          team: loggedInTeam,
          name,
          number: newPlayerNumber.trim() ? Number(newPlayerNumber) : undefined,
          position: newPlayerPosition.trim() || undefined,
        },
        token,
      )
      setSquad((prev) => [...prev, response.player].sort((a, b) => (a.number ?? 999) - (b.number ?? 999)))
      setNewPlayerName('')
      setNewPlayerNumber('')
      setNewPlayerPosition('')
      setSquadMessage(`${name} added to the squad.`)
    } catch (error) {
      setSquadMessage(error instanceof Error ? error.message : 'Could not add that player.')
    }
  }

  const handleRemovePlayer = async (playerId: string) => {
    const token = api.getToken()
    if (!token || !loggedInTeam) {
      return
    }
    try {
      await api.deletePlayer(playerId, loggedInTeam, token)
      setSquad((prev) => prev.filter((player) => player.id !== playerId))
      setSquadMessage('Player removed.')
    } catch (error) {
      setSquadMessage(error instanceof Error ? error.message : 'Could not remove that player.')
    }
  }

  const squadNamesFor = (teamName: string) =>
    squad.filter((player) => player.team.toLowerCase() === teamName.toLowerCase()).map((player) => player.name)

  // Match events are logged against our own team, so the player picker is
  // limited to players that already exist in our squad or saved match lineup.
  const eventPlayerOptionsFor = (match: MatchAnnouncement) => {
    const ownTeam = (loggedInTeam ?? '').trim().toLowerCase()
    if (!ownTeam) {
      return []
    }
    const names = new Set<string>()
    squad.forEach((player) => {
      if (player.team.trim().toLowerCase() === ownTeam) {
        names.add(player.name)
      }
    })
    const lineup = (match.lineups ?? []).find(
      (entry) => entry.team.trim().toLowerCase() === ownTeam,
    )
    lineup?.starters.forEach((player) => names.add(player.name))
    lineup?.substitutes.forEach((player) => names.add(player.name))
    return Array.from(names).sort((a, b) => a.localeCompare(b))
  }

  const handleRequestReschedule = async (match: MatchAnnouncement) => {
    const token = api.getToken()
    const newKickoff = rescheduleDrafts[match.id] ?? ''
    if (!token || !newKickoff) {
      setGlobalError('Choose the new date and time first.')
      return
    }
    if (new Date(newKickoff).getTime() <= Date.now()) {
      setGlobalError('The new kickoff must be in the future.')
      return
    }

    try {
      const request = await api.requestReschedule(
        match.id,
        { newKickoff: new Date(newKickoff).toISOString() },
        token,
      )
      setPendingReschedules((prev) => ({ ...prev, [match.id]: request }))
      setGlobalMessage('Reschedule request sent to the other team.')
    } catch (error) {
      setGlobalError(error instanceof Error ? error.message : 'Could not send that request.')
    }
  }

  const handleRespondReschedule = async (matchId: string, accept: boolean) => {
    const token = api.getToken()
    const request = pendingReschedules[matchId]
    if (!token || !request) {
      return
    }

    try {
      await api.respondReschedule(request.id, accept, token)
      setPendingReschedules((prev) => ({ ...prev, [matchId]: null }))
      setGlobalMessage(accept ? 'Match rescheduled.' : 'Reschedule declined.')
      await loadMyMatches()
    } catch (error) {
      setGlobalError(error instanceof Error ? error.message : 'Could not respond to that request.')
    }
  }

  const handleAddEvent = async (match: MatchAnnouncement) => {
    const token = api.getToken()
    if (!token) {
      return
    }

    const draft = eventDrafts[match.id] ?? { type: 'goal' as const, player: '', minute: '' }
    if (!draft.player.trim()) {
      setGlobalError('Select the player for that event.')
      return
    }
    const validPlayers = eventPlayerOptionsFor(match)
    if (!validPlayers.some((name) => name.toLowerCase() === draft.player.trim().toLowerCase())) {
      setGlobalError('Pick a player from your existing squad or match lineup.')
      return
    }

    try {
      const updated = await api.addMatchEvent(
        match.id,
        {
          type: draft.type,
          player: draft.player.trim(),
          minute: draft.minute ? Number(draft.minute) : undefined,
        },
        token,
      )
      setMyMatches((prev) => prev.map((entry) => (entry.id === match.id ? updated : entry)))
      setEventDrafts((prev) => ({ ...prev, [match.id]: { ...draft, player: '', minute: '' } }))
      setGlobalMessage('Match event added.')
    } catch (error) {
      setGlobalError(error instanceof Error ? error.message : 'Could not add that event.')
    }
  }

  const handleDeleteEvent = async (matchId: string, eventId: string) => {
    const token = api.getToken()
    if (!token) {
      return
    }
    try {
      const updated = await api.deleteMatchEvent(matchId, eventId, token)
      setMyMatches((prev) => prev.map((entry) => (entry.id === matchId ? updated : entry)))
    } catch {
      // Leave the timeline unchanged if the delete fails.
    }
  }

  const addGoalRow = (matchId: string, team: string) => {
    setEditingGoalsByMatchId((prev) => ({
      ...prev,
      [matchId]: [
        ...(prev[matchId] ?? []),
        {
          id: `${Date.now()}-${Math.random().toString(16).slice(2)}`,
          team,
          scorer: '',
          assist: '',
        },
      ],
    }))
  }

  const updateGoalRow = (matchId: string, goalId: string, patch: Partial<GoalDraft>) => {
    setEditingGoalsByMatchId((prev) => ({
      ...prev,
      [matchId]: (prev[matchId] ?? []).map((goal) =>
        goal.id === goalId ? { ...goal, ...patch } : goal,
      ),
    }))
  }

  const removeGoalRow = (matchId: string, goalId: string) => {
    setEditingGoalsByMatchId((prev) => ({
      ...prev,
      [matchId]: (prev[matchId] ?? []).filter((goal) => goal.id !== goalId),
    }))
  }

  const handleDeleteMatch = async (matchId: string) => {
    const token = api.getToken()
    if (!token) {
      setGlobalError('Please log in to delete a match.')
      return
    }

    try {
      await api.deleteMatch(matchId, token)
      setGlobalError('')
      setGlobalMessage('Match deleted.')
      await loadMyMatches()
    } catch (error) {
      setGlobalError(error instanceof Error ? error.message : 'Failed to delete match.')
    }
  }

  const handleAcceptFriendlyFromHub = async (requestId: string) => {
    const token = api.getToken()
    if (!token) {
      setGlobalError('Please log in to accept friendly requests.')
      return
    }

    try {
      await api.acceptFriendlyRequest(requestId, token)
      setDashboardFriendlies((prev) =>
        prev.map((friendly) =>
          friendly.id === requestId
            ? { ...friendly, status: 'accepted', respondedAt: new Date().toISOString() }
            : friendly,
        ),
      )
      setGlobalError('')
      setGlobalMessage('Friendly accepted and match scheduled.')
      await loadMyMatches()
    } catch (error) {
      setGlobalError(error instanceof Error ? error.message : 'Failed to accept friendly request.')
    }
  }

  const handleDeclineFriendlyFromHub = async (requestId: string) => {
    const token = api.getToken()
    if (!token) {
      setGlobalError('Please log in to decline friendly requests.')
      return
    }

    try {
      await api.declineFriendlyRequest(requestId, token)
      setDashboardFriendlies((prev) =>
        prev.map((friendly) =>
          friendly.id === requestId
            ? { ...friendly, status: 'declined', respondedAt: new Date().toISOString() }
            : friendly,
        ),
      )
      setGlobalError('')
      setGlobalMessage('Friendly request declined.')
    } catch (error) {
      setGlobalError(error instanceof Error ? error.message : 'Failed to decline friendly request.')
    }
  }

  const toggleCreateForm = (key: CreateFormKey) => {
    if ((key === 'match' || key === 'friendly' || key === 'manage') && !canCreateMatches) {
      setGlobalError('Only TM, Coach, or captain can access match management tools.')
      return
    }

    setOpenCreateForm((prev) => (prev === key ? null : key))
  }

  const handleMatchInvite = async (match: MatchAnnouncement, decision: 'accept' | 'decline') => {
    const token = api.getToken()
    if (!token) {
      setGlobalError('Please log in again.')
      return
    }

    try {
      await api.respondToMatchInvite(match.id, decision, token)
      setGlobalError('')
      setGlobalMessage(
        decision === 'accept'
          ? `Fixture accepted — ${match.homeTeam} vs ${match.awayTeam} is now scheduled.`
          : 'Fixture declined.',
      )
      await loadMyMatches()
    } catch (error) {
      setGlobalError(error instanceof Error ? error.message : 'Could not answer the invitation.')
    }
  }

  const renderManagedMatchCard = (match: MatchAnnouncement) => {
    const kickoffTime = new Date(match.kickoff)
    const hasStarted = Number.isFinite(kickoffTime.getTime()) && kickoffTime.getTime() <= Date.now()
    const runtimeStatus = getMatchRuntimeStatus(match.kickoff, match.durationMinutes, match.homeScore, match.awayScore)
    // Played matches are locked; the creator can still edit and managers can update the score.
    const canEditMatch = Boolean(
      loggedInTeam &&
        match.createdByTeam === loggedInTeam &&
        (runtimeStatus !== 'finished' || match.createdByAccountId === loggedInAccountId),
    )
    const canUpdateScore = Boolean(
      loggedInTeam &&
        (match.homeTeam === loggedInTeam || match.awayTeam === loggedInTeam) &&
        canCreateMatches &&
        match.status !== 'pending' &&
        match.status !== 'declined',
    )
    const goalsForMatch = editingGoalsByMatchId[match.id] ?? []
    const hasScore = match.homeScore !== undefined && match.awayScore !== undefined

    const getStatusChipColor = (status: string) => {
      if (status === 'finished') return { bg: 'rgba(96,165,64,0.2)', text: '#60a540', border: 'rgba(96,165,64,0.5)' }
      if (status === 'playing') return { bg: 'rgba(255,152,0,0.2)', text: '#ff9800', border: 'rgba(255,152,0,0.5)' }
      return { bg: 'rgba(100,120,160,0.2)', text: '#6478a0', border: 'rgba(100,120,160,0.5)' }
    }

    const isPendingInvite = match.status === 'pending'
    const isDeclinedInvite = match.status === 'declined'
    const statusLabel = isPendingInvite
      ? 'AWAITING REPLY'
      : isDeclinedInvite
        ? 'DECLINED'
        : getMatchStatusLabel(runtimeStatus).toUpperCase()
    const statusColors = isPendingInvite
      ? { bg: 'rgba(244,184,79,0.2)', text: '#f4b84f', border: 'rgba(244,184,79,0.5)' }
      : isDeclinedInvite
        ? { bg: 'rgba(241,111,119,0.2)', text: '#f16f77', border: 'rgba(241,111,119,0.5)' }
        : getStatusChipColor(runtimeStatus)

    return (
      <Card
        key={match.id}
        variant="outlined"
        sx={{
          borderRadius: 2.2,
          borderColor: 'rgba(159,176,201,0.16)',
          bgcolor: 'background.paper',
          overflow: 'hidden',
        }}
      >
        {runtimeStatus === 'playing' && match.status !== 'postponed' && (
          <LiveMatchBanner label={`${match.homeTeam} vs ${match.awayTeam} is live now`} />
        )}
        <CardContent sx={{ p: 2 }}>
          <Stack spacing={1.5}>
            {/* Match Header: Teams and Score */}
            <Stack direction="row" sx={{ justifyContent: 'space-between', alignItems: 'center', gap: 2 }}>
              <Stack direction="row" sx={{ alignItems: 'center', gap: 1.5, flex: 1, minWidth: 0 }}>
                <Box sx={{ fontSize: '1.2rem' }}>⚽</Box>
                <Stack direction="row" sx={{ alignItems: 'center', gap: 1, flex: 1, minWidth: 0 }}>
                  <Typography sx={{ fontWeight: 600, fontSize: '0.95rem', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                    {match.homeTeam}
                  </Typography>
                  <Typography sx={{ color: '#8f9ab4', fontSize: '0.85rem', fontWeight: 500 }}>vs</Typography>
                  <Typography sx={{ fontWeight: 600, fontSize: '0.95rem', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                    {match.awayTeam}
                  </Typography>
                </Stack>
              </Stack>

              {hasScore && (
                <Typography sx={{ fontWeight: 700, fontSize: '1.1rem', color: '#adff0f', minWidth: 'fit-content' }}>
                  {match.homeScore} - {match.awayScore}
                </Typography>
              )}

              <Stack direction="row" sx={{ alignItems: 'center', gap: 1.5 }}>
                <Chip
                  label={statusLabel}
                  size="small"
                  sx={{
                    bgcolor: statusColors.bg,
                    color: statusColors.text,
                    border: `1px solid ${statusColors.border}`,
                    fontWeight: 600,
                    fontSize: '0.7rem',
                    height: 24,
                  }}
                />
                <Box sx={{ color: '#8f9ab4', display: 'flex', alignItems: 'center' }}>
                  <span style={{ fontSize: '1.2rem' }}>›</span>
                </Box>
              </Stack>
            </Stack>

            {/* Match Details: Date, Time, Category */}
            <Stack direction="row" sx={{ gap: 1.5, alignItems: 'center', fontSize: '0.85rem', color: '#8f9ab4' }}>
              <Typography sx={{ fontSize: '0.85rem', color: '#8f9ab4' }}>
                {new Date(match.kickoff).toLocaleString()}
              </Typography>
              <Typography sx={{ fontSize: '0.7rem', color: '#6f7a8f', textTransform: 'uppercase', fontWeight: 600, letterSpacing: '0.05em' }}>
                {match.category}
              </Typography>
            </Stack>

            {/* Venue */}
            <Typography sx={{ fontSize: '0.8rem', color: '#a0a8c0' }}>
              📍 {match.venue}
            </Typography>

            {/* Team sheet (lineup) */}
            {(() => {
              const lineupTeam = [match.homeTeam, match.awayTeam].find(
                (name) => name.trim().toLowerCase() === (loggedInTeam ?? '').trim().toLowerCase(),
              )
              if (!lineupTeam || !canCreateMatches) {
                return null
              }
              const myLineup = (match.lineups ?? []).find(
                (entry) => entry.team.trim().toLowerCase() === lineupTeam.trim().toLowerCase(),
              )
              const lineupLocked = hasStarted || match.status === 'finished' || match.status === 'playing'
              return (
                <Box sx={{ mt: 1.4, pt: 1.2, borderTop: '1px solid rgba(137,151,178,0.1)' }}>
                  <Stack direction="row" sx={{ justifyContent: 'space-between', alignItems: 'center', gap: 1 }}>
                    <Box sx={{ minWidth: 0 }}>
                      <Typography
                        sx={{ fontSize: '0.68rem', fontWeight: 800, letterSpacing: '0.08em', color: '#8f9ab4' }}
                      >
                        TEAM SHEET · {lineupTeam}
                      </Typography>
                      <Typography sx={{ fontSize: '0.78rem', color: myLineup ? '#d7deee' : '#8f9ab4' }}>
                        {myLineup
                          ? `${myLineup.format}-a-side · ${myLineup.starters.length} starters · ${myLineup.substitutes.length} subs`
                          : 'No lineup set yet.'}
                      </Typography>
                    </Box>
                    <Button
                      size="small"
                      variant="outlined"
                      disabled={lineupLocked}
                      onClick={() => setLineupMatchId(match.id)}
                      sx={{ textTransform: 'none', fontWeight: 700, whiteSpace: 'nowrap' }}
                    >
                      {lineupLocked ? 'Locked' : myLineup ? 'Edit lineup' : 'Set lineup'}
                    </Button>
                  </Stack>
                  {myLineup && (
                    <Box sx={{ mt: 0.7, display: 'grid', gap: 0.3 }}>
                      <Typography sx={{ fontSize: '0.74rem', color: '#a0a8c0' }}>
                        <strong>Starters:</strong>{' '}
                        {myLineup.starters
                          .map((player) => (player.number !== undefined ? `${player.name} (#${player.number})` : player.name))
                          .join(', ')}
                      </Typography>
                      {myLineup.substitutes.length > 0 && (
                        <Typography sx={{ fontSize: '0.74rem', color: '#a0a8c0' }}>
                          <strong>Subs:</strong>{' '}
                          {myLineup.substitutes
                            .map((player) => (player.number !== undefined ? `${player.name} (#${player.number})` : player.name))
                            .join(', ')}
                        </Typography>
                      )}
                    </Box>
                  )}
                </Box>
              )
            })()}

            {isPendingInvite && loggedInTeam === match.awayTeam && canCreateMatches && (
              <Stack direction="row" spacing={1} sx={{ mt: 1.5, alignItems: 'center' }}>
                <Typography sx={{ fontSize: '0.78rem', color: '#f4b84f' }}>
                  {match.homeTeam} invited you to play — confirm to schedule it.
                </Typography>
                <Button
                  size="small"
                  variant="contained"
                  onClick={() => void handleMatchInvite(match, 'accept')}
                  sx={{ textTransform: 'none', fontWeight: 800 }}
                >
                  Accept
                </Button>
                <Button
                  size="small"
                  variant="outlined"
                  color="inherit"
                  onClick={() => void handleMatchInvite(match, 'decline')}
                  sx={{ textTransform: 'none' }}
                >
                  Decline
                </Button>
              </Stack>
            )}

            {/* Edit Section */}
            {(canEditMatch || canUpdateScore) && (
              <Box sx={{ mt: 2, pt: 1.5, borderTop: '1px solid rgba(137,151,178,0.1)' }}>
                <Stack spacing={1.5}>
                  {canEditMatch && (
                  <Stack direction={{ xs: 'column', md: 'row' }} spacing={1} sx={{ alignItems: 'flex-end' }}>
                    <TextField
                      label="Kickoff"
                      type="datetime-local"
                      size="small"
                      value={editingKickoffByMatchId[match.id] ?? ''}
                      onChange={(event) =>
                        setEditingKickoffByMatchId((prev) => ({
                          ...prev,
                          [match.id]: event.target.value,
                        }))
                      }
                      slotProps={{ inputLabel: { shrink: true } }}
                      sx={{ flex: 1, minWidth: '150px' }}
                    />
                    <Button variant="outlined" size="small" onClick={() => void handleKickoffUpdate(match.id)}>
                      Update
                    </Button>
                  </Stack>
                  )}

                  {canUpdateScore && hasStarted && (
                    <Stack direction={{ xs: 'column', md: 'row' }} spacing={1} sx={{ alignItems: 'flex-end' }}>
                      <TextField
                        label="Home Score"
                        type="number"
                        size="small"
                        value={editingHomeScoreByMatchId[match.id] ?? 0}
                        onChange={(event) =>
                          setEditingHomeScoreByMatchId((prev) => ({
                            ...prev,
                            [match.id]: Number(event.target.value),
                          }))
                        }
                        slotProps={{ htmlInput: { min: 0 } }}
                        sx={{ minWidth: '100px' }}
                      />
                      <TextField
                        label="Away Score"
                        type="number"
                        size="small"
                        value={editingAwayScoreByMatchId[match.id] ?? 0}
                        onChange={(event) =>
                          setEditingAwayScoreByMatchId((prev) => ({
                            ...prev,
                            [match.id]: Number(event.target.value),
                          }))
                        }
                        slotProps={{ htmlInput: { min: 0 } }}
                        sx={{ minWidth: '100px' }}
                      />
                      <Button variant="outlined" size="small" onClick={() => void handleScoreUpdate(match.id)}>
                        Update Score
                      </Button>
                    </Stack>
                  )}

                  {canUpdateScore && hasStarted && (
                    <Box sx={{ mt: 0.5 }}>
                      <Stack direction="row" sx={{ justifyContent: 'space-between', alignItems: 'center', mb: 0.8 }}>
                        <Typography sx={{ fontSize: '0.72rem', fontWeight: 700, color: '#8f9ab4', letterSpacing: '0.04em' }}>
                          SCORERS &amp; ASSISTS
                        </Typography>
                        <Button
                          size="small"
                          variant="text"
                          onClick={() => addGoalRow(match.id, match.homeTeam)}
                          sx={{ fontSize: '0.7rem', textTransform: 'none' }}
                        >
                          + Add goal
                        </Button>
                      </Stack>

                      {goalsForMatch.length === 0 ? (
                        <Typography sx={{ fontSize: '0.72rem', color: '#6f7a8f' }}>
                          No goals recorded yet.
                        </Typography>
                      ) : (
                        <Stack spacing={0.8}>
                          {goalsForMatch.map((goal) => (
                            <Stack
                              key={goal.id}
                              direction={{ xs: 'column', md: 'row' }}
                              spacing={0.8}
                              sx={{ alignItems: { md: 'center' } }}
                            >
                              <TextField
                                select
                                size="small"
                                label="Team"
                                value={goal.team}
                                onChange={(event) => updateGoalRow(match.id, goal.id, { team: event.target.value })}
                                sx={{ minWidth: 130, '& .MuiInputBase-input': { fontSize: '0.75rem' } }}
                              >
                                <MenuItem value={match.homeTeam}>{match.homeTeam}</MenuItem>
                                <MenuItem value={match.awayTeam}>{match.awayTeam}</MenuItem>
                              </TextField>
                              <Autocomplete
                                freeSolo
                                size="small"
                                options={squadNamesFor(goal.team)}
                                value={goal.scorer}
                                onChange={(_event, value) => updateGoalRow(match.id, goal.id, { scorer: value ?? '' })}
                                onInputChange={(_event, value) => updateGoalRow(match.id, goal.id, { scorer: value })}
                                sx={{ flex: 1, minWidth: 140 }}
                                renderInput={(params) => (
                                  <TextField
                                    {...params}
                                    label="Scorer"
                                    sx={{ '& .MuiInputBase-input': { fontSize: '0.75rem' } }}
                                  />
                                )}
                              />
                              <Autocomplete
                                freeSolo
                                size="small"
                                options={squadNamesFor(goal.team)}
                                value={goal.assist}
                                onChange={(_event, value) => updateGoalRow(match.id, goal.id, { assist: value ?? '' })}
                                onInputChange={(_event, value) => updateGoalRow(match.id, goal.id, { assist: value })}
                                sx={{ flex: 1, minWidth: 140 }}
                                renderInput={(params) => (
                                  <TextField
                                    {...params}
                                    label="Assist (optional)"
                                    sx={{ '& .MuiInputBase-input': { fontSize: '0.75rem' } }}
                                  />
                                )}
                              />
                              <IconButton
                                size="small"
                                color="error"
                                onClick={() => removeGoalRow(match.id, goal.id)}
                                aria-label="Remove goal"
                              >
                                <DeleteOutlineRoundedIcon sx={{ fontSize: '1rem' }} />
                              </IconButton>
                            </Stack>
                          ))}
                        </Stack>
                      )}
                    </Box>
                  )}

                  {canUpdateScore && !hasStarted && (
                    <Typography variant="body2" sx={{ color: '#8f9ab4', fontSize: '0.75rem', fontStyle: 'italic' }}>
                      ℹ️ Scores can only be updated after match starts
                    </Typography>
                  )}

                  {canUpdateScore && (
                    <Box sx={{ border: '1px solid rgba(159,176,201,0.14)', borderRadius: 1.4, p: 1.2 }}>
                      <Typography sx={{ fontWeight: 700, fontSize: '0.78rem', mb: 0.8 }}>Match events</Typography>

                      {(match.events ?? []).length > 0 && (
                        <Stack spacing={0.4} sx={{ mb: 1 }}>
                          {(match.events ?? []).map((event) => (
                            <Stack
                              key={event.id}
                              direction="row"
                              spacing={0.8}
                              sx={{ alignItems: 'center', justifyContent: 'space-between' }}
                            >
                              <Typography sx={{ fontSize: '0.72rem', color: 'text.primary' }} noWrap>
                                {event.minute ? `${event.minute}'` : '—'}{' '}
                                {event.type === 'goal' ? '⚽' : event.type === 'yellow' ? '🟨' : event.type === 'red' ? '🟥' : '🔁'}{' '}
                                {event.player} <Typography component="span" sx={{ fontSize: '0.66rem', color: 'text.secondary' }}>({event.team})</Typography>
                              </Typography>
                              <IconButton size="small" onClick={() => void handleDeleteEvent(match.id, event.id)} aria-label="Remove event">
                                <DeleteOutlineRoundedIcon sx={{ fontSize: '0.85rem' }} />
                              </IconButton>
                            </Stack>
                          ))}
                        </Stack>
                      )}

                      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={0.8}>
                        <TextField
                          select
                          size="small"
                          label="Type"
                          value={(eventDrafts[match.id]?.type ?? 'goal')}
                          onChange={(event) =>
                            setEventDrafts((prev) => ({
                              ...prev,
                              [match.id]: {
                                type: event.target.value as 'goal' | 'yellow' | 'red' | 'sub',
                                player: prev[match.id]?.player ?? '',
                                minute: prev[match.id]?.minute ?? '',
                              },
                            }))
                          }
                          sx={{ minWidth: 104, '& .MuiInputBase-input': { fontSize: '0.74rem' } }}
                        >
                          <MenuItem value="goal">Goal</MenuItem>
                          <MenuItem value="yellow">Yellow</MenuItem>
                          <MenuItem value="red">Red</MenuItem>
                          <MenuItem value="sub">Sub</MenuItem>
                        </TextField>
                        <Autocomplete
                          size="small"
                          options={eventPlayerOptionsFor(match)}
                          value={eventDrafts[match.id]?.player || null}
                          onChange={(_event, value) =>
                            setEventDrafts((prev) => ({
                              ...prev,
                              [match.id]: {
                                type: prev[match.id]?.type ?? 'goal',
                                player: value ?? '',
                                minute: prev[match.id]?.minute ?? '',
                              },
                            }))
                          }
                          onInputChange={(_event, value) =>
                            setEventDrafts((prev) => ({
                              ...prev,
                              [match.id]: {
                                type: prev[match.id]?.type ?? 'goal',
                                player: value,
                                minute: prev[match.id]?.minute ?? '',
                              },
                            }))
                          }
                          noOptionsText="No players yet — add players to your squad first."
                          sx={{ flex: 1, minWidth: 130 }}
                          renderInput={(params) => (
                            <TextField
                              {...params}
                              label="Player"
                              helperText={
                                eventPlayerOptionsFor(match).length === 0
                                  ? 'No squad or lineup players for your team'
                                  : `From ${loggedInTeam ?? 'your team'}'s squad`
                              }
                              sx={{ '& .MuiInputBase-input': { fontSize: '0.74rem' } }}
                            />
                          )}
                        />
                        <TextField
                          size="small"
                          label="Min"
                          type="number"
                          value={eventDrafts[match.id]?.minute ?? ''}
                          onChange={(event) =>
                            setEventDrafts((prev) => ({
                              ...prev,
                              [match.id]: {
                                type: prev[match.id]?.type ?? 'goal',
                                player: prev[match.id]?.player ?? '',
                                minute: event.target.value,
                              },
                            }))
                          }
                          sx={{ width: 76, '& .MuiInputBase-input': { fontSize: '0.74rem' } }}
                          slotProps={{ htmlInput: { min: 1, max: 120 } }}
                        />
                        <Button size="small" variant="outlined" onClick={() => void handleAddEvent(match)}>
                          Add
                        </Button>
                      </Stack>
                    </Box>
                  )}

                  {(canUpdateScore || canEditMatch) && (
                    <Stack direction={{ xs: 'column', sm: 'row' }} spacing={0.8} sx={{ alignItems: { sm: 'center' } }}>
                      <TextField
                        size="small"
                        type="datetime-local"
                        label="New kickoff"
                        value={rescheduleDrafts[match.id] ?? ''}
                        onChange={(event) =>
                          setRescheduleDrafts((prev) => ({ ...prev, [match.id]: event.target.value }))
                        }
                        slotProps={{
                          inputLabel: { shrink: true },
                          htmlInput: { min: toDateTimeInputValue(new Date()) },
                        }}
                        sx={{ '& .MuiInputBase-input': { fontSize: '0.74rem' } }}
                      />
                      <Button
                        size="small"
                        variant="outlined"
                        onClick={() => void handleRequestReschedule(match)}
                        disabled={!(rescheduleDrafts[match.id] ?? '')}
                      >
                        Request reschedule
                      </Button>
                      {pendingReschedules[match.id] && (
                        <Stack direction="row" spacing={0.6} sx={{ alignItems: 'center' }}>
                          <Typography sx={{ fontSize: '0.68rem', color: '#facc15' }}>
                            {pendingReschedules[match.id]?.requestedBy} asked for{' '}
                            {new Date(pendingReschedules[match.id]!.newKickoff).toLocaleString()}
                          </Typography>
                          <Button size="small" variant="contained" onClick={() => void handleRespondReschedule(match.id, true)}>
                            Accept
                          </Button>
                          <Button size="small" variant="outlined" color="inherit" onClick={() => void handleRespondReschedule(match.id, false)}>
                            Decline
                          </Button>
                        </Stack>
                      )}
                    </Stack>
                  )}

                  {canEditMatch && (
                    <Button color="error" variant="outlined" size="small" onClick={() => void handleDeleteMatch(match.id)}>
                      Delete Match
                    </Button>
                  )}
                </Stack>
              </Box>
            )}

            {!canEditMatch && !canUpdateScore && (
              <Typography sx={{ fontSize: '0.8rem', color: '#8f9ab4', fontStyle: 'italic', mt: 1 }}>
                💡 Only the participating team managers can update this match
              </Typography>
            )}
          </Stack>
        </CardContent>
      </Card>
    )
  }

  const getBookingMatchId = (requestId: string) => {
    const hash = requestId.split('').reduce((sum, char) => sum + char.charCodeAt(0), 0)
    return `#M-${2000 + (hash % 8000)}`
  }

  const getBookingReferee = (requestId: string) => {
    const booking = dashboardFriendlies.find((friendly) => friendly.id === requestId)
    return booking?.referee || 'Not assigned'
  }

  const getBookingStatusLabel = (status: 'pending' | 'accepted' | 'declined') => {
    if (status === 'accepted') {
      return 'Accepted'
    }
    if (status === 'declined') {
      return 'Cancelled'
    }
    return 'Pending'
  }

  const getBookingStatusColors = (status: 'pending' | 'accepted' | 'declined') => {
    if (status === 'accepted') {
      return { text: '#20d7a0', border: 'rgba(32,215,160,0.42)', bg: 'rgba(32,215,160,0.12)' }
    }
    if (status === 'declined') {
      return { text: '#ff6b75', border: 'rgba(255,107,117,0.42)', bg: 'rgba(255,107,117,0.12)' }
    }
    return { text: '#ffc44d', border: 'rgba(255,196,77,0.42)', bg: 'rgba(255,196,77,0.12)' }
  }

  const formatBookingDateTime = (preferredDate: string, preferredTime: string) => {
    const parsed = new Date(`${preferredDate}T${preferredTime || '00:00'}`)
    if (!Number.isFinite(parsed.getTime())) {
      return `${preferredDate} · ${preferredTime}`
    }

    return parsed.toLocaleString([], {
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
      hour12: true,
    })
  }

  const lineupMatch = lineupMatchId ? myMatches.find((match) => match.id === lineupMatchId) ?? null : null

  return (
    <Stack spacing={3}>
    

      {!loggedInUser && <Alert severity="info">Log in to use dashboard creation tools.</Alert>}

      {loggedInUser && showSignedIn && (
        <Alert severity="success" onClose={() => setShowSignedIn(false)}>
          Signed in as {loggedInUser}
          {loggedInTeam ? ` · ${loggedInTeam}` : ''}
          {loggedInRole ? ` · ${loggedInRole}` : ''}
        </Alert>
      )}

      <TeamMembersDialog
        open={membersOpen}
        onClose={() => setMembersOpen(false)}
        teamName={team.name?.trim() || loggedInTeam || ''}
      />

      <MatchLineupDialog
        open={Boolean(lineupMatch)}
        match={lineupMatch}
        team={loggedInTeam ?? ''}
        onClose={() => setLineupMatchId(null)}
        onSaved={(updated) => {
          setMyMatches((prev) => prev.map((match) => (match.id === updated.id ? updated : match)))
          updateMatch(updated)
        }}
      />

      {globalError && (
        <Alert severity="error" onClose={() => setGlobalError('')}>
          {globalError}
        </Alert>
      )}
      {globalMessage && (
        <Alert severity="success" onClose={() => setGlobalMessage('')}>
          {globalMessage}
        </Alert>
      )}

      {openCreateForm === null ? (
        <Card
          variant="outlined"
          sx={{
            display: 'none',
            position: 'sticky',
            top: 12,
            zIndex: 5,
            backdropFilter: 'blur(6px)',
            bgcolor: 'rgba(16, 24, 40, 0.8)',
          }}
        >
          <CardContent>
            <Box
              sx={{
                display: 'grid',
                gridTemplateColumns: { xs: 'repeat(2, minmax(0, 1fr))', md: 'repeat(3, minmax(0, 1fr))' },
                gap: 1,
              }}
            >
              {canCreateMatches && (
                <Button variant="contained" onClick={() => toggleCreateForm('match')}>
                  Create Match
                </Button>
              )}
              {canCreateMatches && (
                <Button variant="contained" onClick={() => toggleCreateForm('friendly')}>
                  Request Friendly
                </Button>
              )}
              {canCreateTeam && (
                <Button variant="contained" onClick={() => toggleCreateForm('team')}>
                  Create or Update Team
                </Button>
              )}
              <Button variant="contained" onClick={() => toggleCreateForm('result')}>
                Submit Result
              </Button>
              <Button variant="contained" onClick={() => toggleCreateForm('tournament')}>
                Create Tournament
              </Button>
              {canCreateMatches && (
                <Button variant="contained" onClick={() => toggleCreateForm('manage')}>
                  Manage My Matches
                </Button>
              )}
            </Box>
          </CardContent>
        </Card>
      ) : (
        <Box sx={{ display: 'flex', justifyContent: 'center' }}>
          <Card
            variant="outlined"
            sx={{
              width: '100%',
              maxWidth: openCreateForm === 'match' ? 980 : 620,
              borderColor: 'rgba(137,151,178,0.18)',
              bgcolor: 'background.paper',
            }}
          >
            <CardContent>
              <Stack direction="row" sx={{ justifyContent: 'space-between', alignItems: 'center', mb: 1.5 }}>
                <Typography variant="h6" sx={{ fontWeight: 700 }}>
                  {openCreateForm === 'match' && 'Create New Match'}
                  {openCreateForm === 'friendly' && 'Request Friendly'}
                  {openCreateForm === 'team' && (team.name?.trim() ? `Update ${team.name}` : 'Create my team')}
                  {openCreateForm === 'result' && 'Submit Result'}
                  {openCreateForm === 'tournament' && 'Create Tournament'}
                  {openCreateForm === 'manage' && 'Manage My Matches'}
                </Typography>
                <Button variant="text" onClick={() => setOpenCreateForm(null)} sx={{ color: '#a8b0c4', textTransform: 'none' }}>
                  ← Back to all forms
                </Button>
              </Stack>

              {openCreateForm === 'match' && (
                <Box
                  sx={{
                    display: 'grid',
                    gridTemplateColumns: { xs: '1fr', md: 'minmax(0, 1fr) 280px' },
                    gap: 2,
                    alignItems: 'start',
                  }}
                >
                  <Card
                    variant="outlined"
                    sx={{
                      borderRadius: 3,
                      borderColor: 'rgba(137,151,178,0.2)',
                      background: 'linear-gradient(180deg, rgba(22,24,35,0.96) 0%, rgba(19,21,31,0.96) 100%)',
                    }}
                  >
                    <CardContent>
                      <Box
                        component="form"
                        onSubmit={handleCreateMatch}
                        sx={{
                          border: '1px dashed rgba(188,198,220,0.46)',
                          borderRadius: 2,
                          p: 1.2,
                          display: 'grid',
                          gap: 1.2,
                        }}
                      >
                        <Stack direction="row" spacing={1} sx={{ alignItems: 'center', flexWrap: 'wrap', rowGap: 0.6 }}>
                          <Typography sx={{ fontSize: '0.74rem', color: 'text.secondary' }}>
                            Opponent
                          </Typography>
                          <Button
                            size="small"
                            variant={intraSquad ? 'contained' : 'outlined'}
                            onClick={() => setIntraSquad((prev) => !prev)}
                            sx={{ fontSize: '0.7rem', py: 0.25, px: 1 }}
                          >
                            🤝 Sisi kwa sisi (Team A vs Team B)
                          </Button>
                        </Stack>

                        {intraSquad ? (
                          <Typography sx={{ fontSize: '0.74rem', color: 'text.secondary' }}>
                            Playing your own squad: {loggedInTeam} A vs {loggedInTeam} B. Only venue, time and referee are needed.
                          </Typography>
                        ) : (
                          <TextField
                            select
                            label="Away Team *"
                            placeholder="Select team..."
                            value={awayTeam}
                            onChange={(event) => setAwayTeam(event.target.value)}
                            required
                          >
                            {teamOptions
                              .filter((option) => option.name !== loggedInTeam)
                              .map((option) => (
                                <MenuItem key={option.name} value={option.name}>
                                  {option.name}
                                </MenuItem>
                              ))}
                          </TextField>
                        )}

                        <TextField
                          select
                          label={intraSquad ? 'Referee *' : 'Referee (optional)'}
                          value={matchReferee}
                          onChange={(event) => setMatchReferee(event.target.value)}
                          required={intraSquad}
                        >
                          <MenuItem value="">No preference</MenuItem>
                          {refereeOptions.map((referee) => (
                            <MenuItem key={referee.id} value={referee.name}>
                              {referee.name}
                            </MenuItem>
                          ))}
                        </TextField>

                        <TextField
                          select
                          label="Venue *"
                          placeholder="Select location..."
                          value={venue}
                          onChange={(event) => setVenue(event.target.value)}
                          required
                        >
                          {groundOptions.map((groundOption) => (
                            <MenuItem key={groundOption} value={groundOption}>
                              {groundOption}
                            </MenuItem>
                          ))}
                        </TextField>

                        <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr' }, gap: 1.2 }}>
                          <TextField
                            label="Kickoff *"
                            type="datetime-local"
                            value={kickoff}
                            onChange={(event) => setKickoff(event.target.value)}
                            required
                            slotProps={{ inputLabel: { shrink: true } }}
                          />
                          {isRaceSport(sport) ? (
                            <TextField
                              label="Race to (racks) *"
                              type="number"
                              value={matchRaceTo === 0 ? '' : matchRaceTo}
                              onChange={(event) => setMatchRaceTo(event.target.value === '' ? 0 : Number(event.target.value))}
                              slotProps={{ htmlInput: { min: 1, max: 15, step: 2, inputMode: 'numeric' } }}
                              helperText={RACE_TO_HINT}
                              required
                            />
                          ) : isSetSport(sport) ? (
                            <TextField
                              select
                              label="Sets *"
                              value={String(matchSets)}
                              onChange={(event) => setMatchSets(Number(event.target.value))}
                              helperText="Volleyball and tennis are decided over sets, not time."
                              required
                            >
                              {SET_OPTIONS.map((option) => (
                                <MenuItem key={option} value={String(option)}>
                                  {option} {option === 1 ? 'set' : 'sets'}
                                </MenuItem>
                              ))}
                            </TextField>
                          ) : (
                            <TextField
                              label="Duration (Min) *"
                              type="number"
                              value={durationMinutes}
                              onChange={(event) => setDurationMinutes(Number(event.target.value))}
                              slotProps={{ htmlInput: { min: 1 } }}
                              required
                            />
                          )}
                        </Box>

                        <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr' }, gap: 1.2 }}>
                          <TextField
                            select
                            label="Category *"
                            value={category}
                            onChange={(event) => setCategory(event.target.value as MatchAnnouncement['category'])}
                            required
                          >
                            <MenuItem value="League">League</MenuItem>
                            <MenuItem value="Friendly">Friendly</MenuItem>
                            <MenuItem value="Cup">Cup</MenuItem>
                          </TextField>
                          <TextField
                            select
                            label="Sport *"
                            value={sport}
                            onChange={(event) => setSport(event.target.value as MatchAnnouncement['sport'])}
                            required
                          >
                            {sports.map((sportItem) => (
                              <MenuItem key={sportItem} value={sportItem}>
                                {sportItem}
                              </MenuItem>
                            ))}
                          </TextField>
                        </Box>

                        <TextField
                          label="Additional Comments"
                          placeholder="Special instructions for the match..."
                          value={comment}
                          onChange={(event) => setComment(event.target.value)}
                          multiline
                          rows={4}
                        />

                        <Button
                          type="submit"
                          variant="contained"
                          disabled={!loggedInUser}
                          sx={{
                            mt: 0.4,
                            borderRadius: 1.6,
                            py: 1.1,
                            fontWeight: 900,
                            fontSize: '1.02rem',
                          }}
                        >
                          ⊕ Create match
                        </Button>
                      </Box>
                    </CardContent>
                  </Card>

                  <Stack spacing={1.6}>
                    <Card
                      variant="outlined"
                      sx={{
                        borderRadius: 2.4,
                        borderColor: 'rgba(137,151,178,0.2)',
                        bgcolor: 'rgba(28,30,44,0.92)',
                      }}
                    >
                      <CardContent>
                        <Typography sx={{ fontWeight: 800, fontSize: '1.28rem', mb: 0.6 }}>Match Summary</Typography>
                        <Typography sx={{ color: '#9da6bb', fontSize: '0.9rem', mb: 1.2 }}>
                          Fill out the form to generate a new match card. Once created, teams receive an automated notification.
                        </Typography>

                        <Box sx={{ borderRadius: 2, bgcolor: 'rgba(17,19,30,0.8)', p: 1.2, border: '1px solid rgba(137,151,178,0.16)' }}>
                          <Stack direction="row" sx={{ justifyContent: 'space-between', alignItems: 'center' }}>
                            <Typography sx={{ color: '#dce3f7', fontWeight: 700, fontSize: '0.86rem' }}>{loggedInTeam || 'Home team'}</Typography>
                            <Typography sx={{ color: '#6f7792', fontWeight: 800, fontSize: '0.76rem' }}>VS</Typography>
                            <Typography sx={{ color: '#dce3f7', fontWeight: 700, fontSize: '0.86rem', textAlign: 'right' }}>{awayTeam || 'Away team'}</Typography>
                          </Stack>
                          <Typography sx={{ color: '#77809a', fontSize: '0.75rem', mt: 1 }}>
                            {venue || 'Venue'}
                          </Typography>
                          <Typography sx={{ color: '#77809a', fontSize: '0.75rem', mt: 0.3 }}>
                            {kickoff ? new Date(kickoff).toLocaleString() : 'Kickoff'}
                          </Typography>
                        </Box>
                      </CardContent>
                    </Card>

                    <Card
                      variant="outlined"
                      sx={{
                        borderRadius: 2.4,
                        borderColor: 'rgba(126,214,56,0.42)',
                        bgcolor: 'rgba(20,37,16,0.85)',
                      }}
                    >
                      <CardContent>
                        <Stack direction="row" spacing={1} sx={{ alignItems: 'center', mb: 0.7 }}>
                          <Box sx={{ width: 26, height: 26, borderRadius: 1, bgcolor: 'rgba(168,255,4,0.24)', display: 'grid', placeItems: 'center', color: '#a8ff04' }}>
                            <LightbulbOutlinedIcon sx={{ fontSize: '0.95rem' }} />
                          </Box>
                          <Typography sx={{ fontWeight: 800 }}>Pro Tip</Typography>
                        </Stack>
                        <Typography sx={{ color: '#9dc08d', fontSize: '0.82rem' }}>
                          Selecting a verified venue helps attach ground coordinates and facilities to the match invitation.
                        </Typography>
                      </CardContent>
                    </Card>
                  </Stack>
                </Box>
              )}

              {openCreateForm === 'friendly' && (
                <Box component="form" onSubmit={handleCreateFriendly} sx={{ display: 'grid', gap: 1.25 }}>
                  <Autocomplete
                    options={teamOptions.map((option) => option.name).filter((name) => name !== loggedInTeam)}
                    value={friendlyTeamName || null}
                    onChange={(_, value) => setFriendlyTeamName(value ?? '')}
                    autoHighlight
                    noOptionsText="No registered teams match"
                    renderOption={(props, option) => {
                      const logo = teamOptions.find((team) => team.name === option)?.logoUrl
                      return (
                        <Box component="li" {...props} sx={{ gap: 1 }}>
                          {logo ? (
                            <Avatar src={logo} sx={{ width: 22, height: 22 }} />
                          ) : (
                            <Avatar sx={{ width: 22, height: 22, fontSize: '0.6rem', bgcolor: 'rgba(76,227,163,0.15)', color: '#4ce3a3' }}>
                              {option.charAt(0).toUpperCase()}
                            </Avatar>
                          )}
                          {option}
                        </Box>
                      )
                    }}
                    renderInput={(params) => (
                      <TextField
                        {...params}
                        label="Opponent team"
                        placeholder="Search teams…"
                        required={!isIndividualSport(friendlySport)}
                      />
                    )}
                    sx={{ display: isIndividualSport(friendlySport) ? 'none' : undefined }}
                  />
                  <TextField
                    select
                    label="Sport"
                    value={friendlySport}
                    onChange={(event) => setFriendlySport(event.target.value)}
                    helperText="The friendly will be played in this sport."
                  >
                    {['Football', 'Handball', 'Volleyball', 'Basketball', 'Rugby', 'Tennis', 'Paddle Tennis', 'Table Tennis', 'Pool Table'].map((name) => (
                      <MenuItem key={name} value={name}>
                        {name}
                      </MenuItem>
                    ))}
                  </TextField>
                  {isIndividualSport(friendlySport) && (
                    <>
                      <TextField
                        select
                        label="Opponent type"
                        value={opponentType}
                        onChange={(event) => setOpponentType(event.target.value as 'team' | 'player')}
                        helperText="Play a club, or an individual player."
                      >
                        <MenuItem value="team">Team</MenuItem>
                        <MenuItem value="player">Individual player</MenuItem>
                      </TextField>

                      {opponentType === 'team' && (
                        <Autocomplete
                          size="small"
                          options={sportTeamNames
                            .filter((name) => name !== loggedInTeam)}
                          value={friendlyTeamName || null}
                          onChange={(_event, value) => setFriendlyTeamName(value ?? '')}
                          renderInput={(params) => (
                            <TextField
                              {...params}
                              label="Opponent team"
                              placeholder="Search registered teams…"
                              helperText={`Only teams playing ${friendlySport} appear here.`}
                              required
                            />
                          )}
                        />
                      )}

                      {opponentType === 'player' && (
                        <Autocomplete
                          size="small"
                          options={poolPlayers.map((player) => player.name)}
                          value={poolOpponent || null}
                          onChange={(_event, value) => setPoolOpponent(value ?? '')}
                          renderInput={(params) => (
                            <TextField
                              {...params}
                              label={`Challenge ${friendlySport} player`}
                              placeholder="Search registered players…"
                              helperText={
                                poolPlayers.length > 0
                                  ? `Pick the ${friendlySport} player you want to challenge.`
                                  : `No ${friendlySport} players registered yet.`
                              }
                            />
                          )}
                        />
                      )}
                    </>
                  )}
                  <TextField
                    label="Contact"
                    value={friendlyContact}
                    onChange={(event) => setFriendlyContact(event.target.value)}
                    placeholder="0712 345 678 or name@email.com"
                    helperText={KENYAN_PHONE_HINT}
                    required
                  />
                  <TextField
                    label="Preferred date"
                    type="date"
                    value={friendlyPreferredDate}
                    onChange={(event) => setFriendlyPreferredDate(event.target.value)}
                    required
                    slotProps={{
                      inputLabel: { shrink: true },
                      htmlInput: { min: new Date().toISOString().slice(0, 10) },
                    }}
                  />
                  <TextField
                    label="Preferred time"
                    type="time"
                    value={friendlyPreferredTime}
                    onChange={(event) => setFriendlyPreferredTime(event.target.value)}
                    required
                    slotProps={{ inputLabel: { shrink: true } }}
                  />
                  {isRaceSport(friendlySport) && (
                    <TextField
                      label="Race to (racks)"
                      type="number"
                      value={friendlyRaceTo === 0 ? '' : friendlyRaceTo}
                      onChange={(event) => setFriendlyRaceTo(event.target.value === '' ? 0 : Number(event.target.value))}
                      slotProps={{ htmlInput: { min: 1, max: 15, step: 2, inputMode: 'numeric' } }}
                      helperText={RACE_TO_HINT}
                    />
                  )}
                  {isIndividualSport(friendlySport) ? (
                    <TextField
                      label="Venue"
                      value={friendlyLocation}
                      onChange={(event) => setFriendlyLocation(event.target.value)}
                      placeholder="e.g. Cue Lounge, Westlands"
                      required
                    />
                  ) : (
                  <TextField
                    select
                    label="Ground"
                    value={friendlyLocation}
                    onChange={(event) => setFriendlyLocation(event.target.value)}
                    required
                  >
                    {groundOptions.map((groundOption) => (
                      <MenuItem key={groundOption} value={groundOption}>
                        {groundOption}
                      </MenuItem>
                    ))}
                  </TextField>
                  )}
                  <TextField
                    select
                    label="Referee"
                    value={friendlyReferee}
                    onChange={(event) => setFriendlyReferee(event.target.value)}
                    helperText={
                      refereeOptions.length > 0
                        ? 'Pick a registered referee or leave it at “No preference”.'
                        : 'No referee accounts registered yet — leave it at “No preference”.'
                    }
                  >
                    <MenuItem value="">No preference</MenuItem>
                    {refereeOptions.map((referee) => (
                      <MenuItem key={referee.id} value={referee.name}>
                        {referee.name}
                      </MenuItem>
                    ))}
                  </TextField>
                  <TextField
                    label="Note"
                    value={friendlyNote}
                    onChange={(event) => setFriendlyNote(event.target.value)}
                    multiline
                    rows={2}
                    required
                  />
                  <Button type="submit" variant="contained" disabled={!loggedInUser}>
                    Send request
                  </Button>
                </Box>
              )}

              {openCreateForm === 'team' && (
                <>
                  {!canCreateTeam && (
                    <Alert severity="info" sx={{ mb: 1.5 }}>
                      Only TM, Coach, captain, or an admin can create a team.
                    </Alert>
                  )}
                  <Alert severity={team.name?.trim() ? 'info' : 'success'} sx={{ mb: 1.5 }}>
                    {team.name?.trim()
                      ? `You are updating ${team.name}. This is the registered club profile — editing it does not create a new team.`
                      : 'Your account is not linked to a registered team yet. Select an existing team below if your club is already registered, or create your team.'}
                  </Alert>
                  <Box
                    sx={{
                      mb: 1.75,
                      p: 1.6,
                      borderRadius: 2,
                      border: '1px dashed rgba(188,198,220,0.4)',
                      display: 'grid',
                      gap: 1,
                    }}
                  >
                    <Typography sx={{ fontSize: '0.72rem', letterSpacing: '0.12em', fontWeight: 800, color: 'primary.main' }}>
                      ALREADY REGISTERED? SELECT YOUR TEAM
                    </Typography>
                    <Typography sx={{ fontSize: '0.84rem', color: 'text.secondary', lineHeight: 1.5 }}>
                      One team can have more than one official (TM, coach, captain). If another official
                      already created your club, select it here — don’t create the same team again.
                    </Typography>
                    <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1}>
                      <TextField
                        select
                        fullWidth
                        label="Registered teams"
                        value={selectedRegisteredTeam}
                        onChange={(event) => setSelectedRegisteredTeam(event.target.value)}
                      >
                        <MenuItem value="">Select a team...</MenuItem>
                        {teamOptions.map((option) => (
                          <MenuItem key={option.name} value={option.name}>
                            {option.name}
                          </MenuItem>
                        ))}
                      </TextField>
                      <Button
                        variant="outlined"
                        onClick={() => void handleSelectRegisteredTeam()}
                        disabled={!selectedRegisteredTeam}
                        sx={{ fontWeight: 800, whiteSpace: 'nowrap' }}
                      >
                        Use this team
                      </Button>
                    </Stack>
                  </Box>
                  {!team.name?.trim() && (
                    <Typography sx={{ mb: 1.25, fontSize: '0.8rem', fontWeight: 700, color: 'text.secondary' }}>
                      CREATE MY TEAM
                    </Typography>
                  )}
                  <Box component="form" onSubmit={handleSaveTeam} sx={{ display: 'grid', gap: 1.25 }}>
                    <TextField label="Team name" value={teamName} onChange={(event) => setTeamName(event.target.value)} required />
                    <TextField select label="Region" value={county} onChange={(event) => setCounty(event.target.value)} required>
                      {KENYA_COUNTIES.map((countyName) => (
                        <MenuItem key={countyName} value={countyName}>
                          {countyName}
                        </MenuItem>
                      ))}
                    </TextField>
                    <TextField
                      label="Phone number"
                      value={teamPhone}
                      onChange={(event) => setTeamPhone(event.target.value)}
                      placeholder="0712 345 678"
                      helperText="Optional — the contact number for the club."
                    />
                    <TextField label="Home ground" value={homeGround} onChange={(event) => setHomeGround(event.target.value)} required />
                    <Button type="submit" variant="contained" disabled={!canCreateTeam}>
                      {team.name?.trim() ? 'Update team' : 'Create my team'}
                    </Button>
                  </Box>

                  <Box sx={{ mt: 2.6 }}>
                    <Stack direction="row" sx={{ alignItems: 'center', justifyContent: 'space-between', mb: 1 }}>
                      <Typography sx={{ fontWeight: 800, fontSize: '0.86rem' }}>Squad</Typography>
                      <Chip size="small" label={`${squad.length} players`} sx={{ height: 20, fontSize: '0.62rem' }} />
                    </Stack>
                    <Typography sx={{ color: 'text.secondary', fontSize: '0.74rem', mb: 1.2 }}>
                      Add your players once — they then appear as scorer and assist options when you report a score.
                    </Typography>

                    {squad.length > 0 && (
                      <Stack spacing={0.7} sx={{ mb: 1.4 }}>
                        {squad.map((player) => (
                          <Stack
                            key={player.id}
                            direction="row"
                            spacing={1}
                            sx={{
                              alignItems: 'center',
                              justifyContent: 'space-between',
                              border: '1px solid rgba(159,176,201,0.14)',
                              borderRadius: 1.2,
                              px: 1.1,
                              py: 0.6,
                            }}
                          >
                            <Stack direction="row" spacing={1} sx={{ alignItems: 'center', minWidth: 0 }}>
                              <Box
                                sx={{
                                  width: 24,
                                  height: 24,
                                  borderRadius: '50%',
                                  display: 'grid',
                                  placeItems: 'center',
                                  bgcolor: 'rgba(76,227,163,0.14)',
                                  color: 'primary.main',
                                  fontSize: '0.66rem',
                                  fontWeight: 800,
                                }}
                              >
                                {player.number ?? '–'}
                              </Box>
                              <Typography
                                component={Link}
                                to={`/player?team=${encodeURIComponent(player.team)}&name=${encodeURIComponent(player.name)}`}
                                sx={{
                                  fontSize: '0.8rem',
                                  fontWeight: 700,
                                  color: 'inherit',
                                  textDecoration: 'none',
                                  '&:hover': { color: 'primary.main' },
                                }}
                                noWrap
                              >
                                {player.name}
                              </Typography>
                              {player.position && (
                                <Typography sx={{ fontSize: '0.66rem', color: 'text.secondary' }} noWrap>
                                  {player.position}
                                </Typography>
                              )}
                            </Stack>
                            <IconButton
                              size="small"
                              color="error"
                              aria-label={`Remove ${player.name}`}
                              onClick={() => void handleRemovePlayer(player.id)}
                            >
                              <DeleteOutlineRoundedIcon sx={{ fontSize: '0.95rem' }} />
                            </IconButton>
                          </Stack>
                        ))}
                      </Stack>
                    )}

                    <Box component="form" onSubmit={handleAddPlayer} sx={{ display: 'grid', gap: 1 }}>
                      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1}>
                        <TextField
                          size="small"
                          label="Player name"
                          value={newPlayerName}
                          onChange={(event) => setNewPlayerName(event.target.value)}
                          sx={{ flex: 2 }}
                        />
                        <TextField
                          size="small"
                          label="No."
                          type="number"
                          value={newPlayerNumber}
                          onChange={(event) => setNewPlayerNumber(event.target.value)}
                          sx={{ flex: 0.6 }}
                          slotProps={{ htmlInput: { min: 1, max: 99 } }}
                        />
                        <TextField
                          size="small"
                          label="Position"
                          value={newPlayerPosition}
                          onChange={(event) => setNewPlayerPosition(event.target.value)}
                          placeholder="GK, DF, MF, FW"
                          sx={{ flex: 1 }}
                        />
                      </Stack>
                      <Button type="submit" variant="outlined" size="small" disabled={!loggedInTeam}>
                        Add player
                      </Button>
                      {squadMessage && (
                        <Typography sx={{ fontSize: '0.72rem', color: 'text.secondary' }}>{squadMessage}</Typography>
                      )}
                    </Box>
                  </Box>
                </>
              )}

              {openCreateForm === 'result' && (
                <Box component="form" onSubmit={handleCreateResult} sx={{ display: 'grid', gap: 1.25 }}>
                  <TextField select label="Home team" value={resultHomeTeam} onChange={(event) => setResultHomeTeam(event.target.value)} required>
                    {teamNames.map((name) => (
                      <MenuItem key={name} value={name}>
                        {name}
                      </MenuItem>
                    ))}
                  </TextField>
                  <TextField select label="Away team" value={resultAwayTeam} onChange={(event) => setResultAwayTeam(event.target.value)} required>
                    {teamNames.map((name) => (
                      <MenuItem key={name} value={name}>
                        {name}
                      </MenuItem>
                    ))}
                  </TextField>
                  <Stack direction="row" spacing={1.25}>
                    <TextField label="Home score" type="number" value={resultHomeScore} onChange={(event) => setResultHomeScore(Number(event.target.value))} slotProps={{ htmlInput: { min: 0 } }} required fullWidth />
                    <TextField label="Away score" type="number" value={resultAwayScore} onChange={(event) => setResultAwayScore(Number(event.target.value))} slotProps={{ htmlInput: { min: 0 } }} required fullWidth />
                  </Stack>
                  <TextField label="Venue" value={resultVenue} onChange={(event) => setResultVenue(event.target.value)} required />
                  <TextField label="Played on" type="date" value={resultPlayedOn} onChange={(event) => setResultPlayedOn(event.target.value)} slotProps={{ inputLabel: { shrink: true } }} required />
                  <TextField label="Reported by" value={resultReportedBy} onChange={(event) => setResultReportedBy(event.target.value)} required />
                  <Button type="submit" variant="contained">
                    Submit result
                  </Button>
                </Box>
              )}

              {openCreateForm === 'tournament' && (
                <>
                  <Box component="form" onSubmit={handleCreateTournament} sx={{ display: 'grid', gap: 1.25 }}>
                    <TextField label="Tournament name" value={tournamentName} onChange={(event) => setTournamentName(event.target.value)} required />
                    <TextField select label="Sport" value={tournamentSport} onChange={(event) => setTournamentSport(event.target.value as MatchAnnouncement['sport'])} required>
                      {sports.map((sportItem) => (
                        <MenuItem key={sportItem} value={sportItem}>
                          {sportItem}
                        </MenuItem>
                      ))}
                    </TextField>
                    <TextField select label="Format" value={tournamentFormat} onChange={(event) => setTournamentFormat(event.target.value)} required>
                      {['Knockout', 'League', 'Group+Knockout', 'Round Robin'].map((formatItem) => (
                        <MenuItem key={formatItem} value={formatItem}>
                          {formatItem}
                        </MenuItem>
                      ))}
                    </TextField>
                    <TextField
                      select
                      label="Tournament type"
                      value={tournamentType}
                      onChange={(event) => setTournamentType(event.target.value as 'open' | 'closed')}
                      required
                      helperText={
                        tournamentType === 'open'
                          ? 'Any team can register until the limit is reached.'
                          : 'You choose the teams; self-registration is disabled.'
                      }
                    >
                      <MenuItem value="open">OPEN — self-registration</MenuItem>
                      <MenuItem value="closed">CLOSED — organiser picks teams</MenuItem>
                    </TextField>
                    <TextField
                      label={tournamentType === 'open' ? 'Max teams' : 'Roster size (optional)'}
                      type="number"
                      value={tournamentMaxTeams}
                      onChange={(event) => {
                        const value = event.target.value
                        setTournamentMaxTeams(value === '' ? '' : Math.max(2, Math.floor(Number(value))))
                      }}
                      slotProps={{ htmlInput: { min: 2, step: 1 } }}
                      required={tournamentType === 'open'}
                      helperText={
                        tournamentType === 'open'
                          ? 'Registration closes when this many teams join.'
                          : 'Leave blank to define the roster later.'
                      }
                    />
                    <Autocomplete
                      multiple
                      options={teamNames}
                      value={tournamentTeams}
                      onChange={(_, value) => {
                        const max = tournamentMaxTeams === '' ? undefined : Number(tournamentMaxTeams)
                        setTournamentTeams(max ? value.slice(0, max) : value)
                      }}
                      getOptionDisabled={(option) => {
                        const max = tournamentMaxTeams === '' ? undefined : Number(tournamentMaxTeams)
                        return Boolean(
                          max && !tournamentTeams.includes(option) && tournamentTeams.length >= max,
                        )
                      }}
                      disableCloseOnSelect
                      autoHighlight
                      noOptionsText="No registered teams match"
                      renderOption={(props, option) => {
                        const logo = teamOptions.find((team) => team.name === option)?.logoUrl
                        return (
                          <Box component="li" {...props} sx={{ gap: 1 }}>
                            {logo ? (
                              <Avatar src={logo} sx={{ width: 22, height: 22 }} />
                            ) : (
                              <Avatar sx={{ width: 22, height: 22, fontSize: '0.6rem', bgcolor: 'rgba(76,227,163,0.15)', color: '#4ce3a3' }}>
                                {option.charAt(0).toUpperCase()}
                              </Avatar>
                            )}
                            {option}
                          </Box>
                        )
                      }}
                      renderInput={(params) => (
                        <TextField
                          {...params}
                          label={tournamentType === 'closed' ? 'Participating teams' : 'Pre-registered teams (optional)'}
                          placeholder="Search teams…"
                          helperText={
                            tournamentType === 'closed'
                              ? 'Pick at least 2 registered teams. Self-registration is disabled.'
                              : 'Optional. Others can still register until the limit.'
                          }
                          required={tournamentType === 'closed'}
                        />
                      )}
                      sx={{ '& .MuiAutocomplete-tag': { fontSize: '0.72rem' } }}
                    />
                    <TextField label="Venue" value={tournamentVenue} onChange={(event) => setTournamentVenue(event.target.value)} required />
                    <Stack direction="row" spacing={1.25}>
                      <TextField
                        label="Start date"
                        type="date"
                        value={tournamentStartDate}
                        onChange={(event) => setTournamentStartDate(event.target.value)}
                        slotProps={{ inputLabel: { shrink: true } }}
                        required
                        fullWidth
                      />
                      <TextField
                        label="End date"
                        type="date"
                        value={tournamentEndDate}
                        onChange={(event) => setTournamentEndDate(event.target.value)}
                        slotProps={{ inputLabel: { shrink: true } }}
                        required
                        fullWidth
                      />
                    </Stack>
                    <TextField select label="Status" value={tournamentStatus} onChange={(event) => setTournamentStatus(event.target.value as TournamentStatus)} required>
                      <MenuItem value="upcoming">upcoming</MenuItem>
                      <MenuItem value="registration open">registration open</MenuItem>
                      <MenuItem value="ongoing">ongoing</MenuItem>
                    </TextField>
                    <Button type="submit" variant="contained">
                      Create tournament
                    </Button>
                  </Box>

                  <Stack spacing={1} sx={{ mt: 2 }}>
                    {tournaments.slice(0, 3).map((item) => (
                      <Stack key={item.id} direction="row" sx={{ justifyContent: 'space-between', alignItems: 'center' }}>
                        <Typography variant="body2">
                          {item.name} · {item.period}
                        </Typography>
                        <Chip label={item.status} size="small" />
                      </Stack>
                    ))}
                  </Stack>
                </>
              )}

              {openCreateForm === 'manage' && (
                <>
                  <Stack direction="row" sx={{ justifyContent: 'flex-end', alignItems: 'center', mb: 2.5 }}>
                    <Button variant="outlined" onClick={() => void loadMyMatches()} disabled={loadingMyMatches || !loggedInAccountId}>
                      Refresh
                    </Button>
                  </Stack>

                  {loadingMyMatches && (
                    <Box sx={{ mb: 2 }}>
                      <RowSkeleton rows={4} height={64} />
                    </Box>
                  )}

                  {!loggedInAccountId && (
                    <Typography color="text.secondary">Log in to manage your team matches.</Typography>
                  )}

                  {loggedInAccountId && myMatches.length === 0 && !loadingMyMatches && (
                    <Typography color="text.secondary">No matches found for your team.</Typography>
                  )}

                  <Stack spacing={3}>
                    {/* SCHEDULED MATCHES SECTION */}
                    <Stack spacing={1.5}>
                      <Typography
                        sx={{
                          fontSize: '0.75rem',
                          fontWeight: 700,
                          letterSpacing: '0.1em',
                          color: '#adff0f',
                          textTransform: 'uppercase',
                        }}
                      >
                        • SCHEDULED MATCHES
                      </Typography>
                      {scheduledRuntimeMatches.length === 0 ? (
                        <Card
                          variant="outlined"
                          sx={{
                            borderColor: 'rgba(137,151,178,0.12)',
                            bgcolor: 'rgba(13,22,40,0.6)',
                            borderRadius: 2,
                          }}
                        >
                          <CardContent sx={{ py: 3.5, textAlign: 'center' }}>
                            <Typography color="text.secondary">No scheduled matches right now.</Typography>
                          </CardContent>
                        </Card>
                      ) : (
                        <Stack spacing={1.5}>
                          {scheduledRuntimeMatches.map((match) => renderManagedMatchCard(match))}
                        </Stack>
                      )}
                    </Stack>

                    {/* PLAYING NOW SECTION */}
                    <Stack spacing={1.5}>
                      <Typography
                        sx={{
                          fontSize: '0.75rem',
                          fontWeight: 700,
                          letterSpacing: '0.1em',
                          color: '#adff0f',
                          textTransform: 'uppercase',
                        }}
                      >
                        • PLAYING NOW
                      </Typography>
                      {playingRuntimeMatches.length === 0 ? (
                        <Card
                          variant="outlined"
                          sx={{
                            borderColor: 'rgba(137,151,178,0.12)',
                            bgcolor: 'rgba(13,22,40,0.6)',
                            borderRadius: 2,
                          }}
                        >
                          <CardContent sx={{ py: 3.5, textAlign: 'center' }}>
                            <Typography color="text.secondary">No matches playing right now.</Typography>
                          </CardContent>
                        </Card>
                      ) : (
                        <Stack spacing={1.5}>
                          {playingRuntimeMatches.map((match) => renderManagedMatchCard(match))}
                        </Stack>
                      )}
                    </Stack>

                    {/* PLAYED MATCHES SECTION */}
                    <Stack spacing={1.5}>
                      <Typography
                        sx={{
                          fontSize: '0.75rem',
                          fontWeight: 700,
                          letterSpacing: '0.1em',
                          color: '#adff0f',
                          textTransform: 'uppercase',
                        }}
                      >
                        • PLAYED MATCHES
                      </Typography>
                      {finishedRuntimeMatches.length === 0 ? (
                        <Card
                          variant="outlined"
                          sx={{
                            borderColor: 'rgba(137,151,178,0.12)',
                            bgcolor: 'rgba(13,22,40,0.6)',
                            borderRadius: 2,
                          }}
                        >
                          <CardContent sx={{ py: 3.5, textAlign: 'center' }}>
                            <Typography color="text.secondary">No played matches yet.</Typography>
                          </CardContent>
                        </Card>
                      ) : (
                        <Stack spacing={1.5}>
                          {finishedRuntimeMatches.map((match) => renderManagedMatchCard(match))}
                        </Stack>
                      )}
                    </Stack>
                  </Stack>
                </>
              )}
            </CardContent>
          </Card>
        </Box>
      )}

      {openCreateForm === null && (
      <Stack spacing={1.6}>
        <Stack direction="row" sx={{ justifyContent: 'space-between', alignItems: 'flex-start', gap: 1.2, flexWrap: 'wrap' }}>
          <Box>
            <Typography sx={{ color: '#7f88a0', fontSize: '0.78rem', letterSpacing: '0.02em' }}>
              Booking · Week of Aug 15 - 22, 2026
            </Typography>
            <Typography variant="h3" sx={{ fontWeight: 800, mt: 0.15, fontSize: { xs: '1.15rem', md: '2.1rem' } }}>
              Match Booking
            </Typography>
          </Box>

          <Stack direction="row" spacing={1} sx={{ flexWrap: 'wrap' }}>
            <Button
              size="small"
              variant="outlined"
              startIcon={<CalendarMonthOutlinedIcon sx={{ fontSize: '0.95rem' }} />}
              sx={{ textTransform: 'none', borderColor: 'rgba(159,176,201,0.2)', color: '#9ea7bf', bgcolor: 'background.paper' }}
            >
              Aug 15, 2026 - Aug 22, 2026
            </Button>
            <Button
              size="small"
              variant="outlined"
              startIcon={<IosShareOutlinedIcon sx={{ fontSize: '0.95rem' }} />}
              sx={{ textTransform: 'none', borderColor: 'rgba(159,176,201,0.2)', color: '#d7deef', bgcolor: 'background.paper' }}
            >
              Export
            </Button>
            <Button
              size="small"
              variant="contained"
              startIcon={<GroupsOutlinedIcon sx={{ fontSize: '0.95rem' }} />}
              onClick={() => setMembersOpen(true)}
              sx={{ textTransform: 'none', fontWeight: 800 }}
            >
              Members &amp; invites
            </Button>
          </Stack>
        </Stack>

        <Box sx={{ display: 'grid', gap: 1.5, gridTemplateColumns: { xs: '1fr', lg: '2.05fr 1fr' } }}>
          <Card
            variant="outlined"
            sx={{
              borderRadius: 2.2,
              borderColor: 'rgba(159,176,201,0.16)',
              bgcolor: 'background.paper',
              overflow: 'hidden',
              minHeight: 290,
            }}
          >
            {featuredFriendly ? (
              <>
                <Box
                  sx={{
                    px: 2,
                    py: 1.6,
                    background:
                      'repeating-linear-gradient(135deg, rgba(255,255,255,0.03) 0, rgba(255,255,255,0.03) 2px, transparent 2px, transparent 7px)',
                    borderBottom: '1px solid rgba(159,176,201,0.12)',
                  }}
                >
                  <Stack direction="row" sx={{ justifyContent: 'flex-end', mb: 1.5 }}>
                    <Chip
                      size="small"
                      label={`● ${getBookingStatusLabel(featuredFriendly.status)}`}
                      variant="outlined"
                      sx={{
                        color: getBookingStatusColors(featuredFriendly.status).text,
                        borderColor: getBookingStatusColors(featuredFriendly.status).border,
                        bgcolor: getBookingStatusColors(featuredFriendly.status).bg,
                        '& .MuiChip-label': { fontWeight: 700, fontSize: '0.72rem' },
                      }}
                    />
                  </Stack>

                  <Box
                    sx={{
                      display: 'grid',
                      gridTemplateColumns: 'minmax(0, 1fr) auto minmax(0, 1fr)',
                      alignItems: 'center',
                      gap: 1.6,
                    }}
                  >
                    <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
                      <Avatar sx={{ width: 44, height: 44, bgcolor: 'rgba(65,90,255,0.32)', color: '#b9c5ff', fontWeight: 800 }}>
                        {featuredFriendly.requesterTeam.charAt(0).toUpperCase()}
                      </Avatar>
                      <Box sx={{ minWidth: 0 }}>
                        <Typography sx={{ color: 'text.secondary', fontSize: { xs: '0.58rem', md: '0.68rem' }, letterSpacing: '0.08em' }}>HOME</Typography>
                        <Typography variant="h3" sx={{ fontWeight: 800, fontSize: { xs: '1.1rem', sm: '1.45rem', md: '1.85rem' }, lineHeight: 1.05, overflowWrap: 'anywhere' }}>{featuredFriendly.requesterTeam}</Typography>
                      </Box>
                    </Stack>

                    <Box
                      sx={{
                        px: { xs: 1, sm: 1.2 },
                        py: { xs: 0.75, sm: 0.9 },
                        borderRadius: 1.4,
                        bgcolor: '#a3ff00',
                        color: '#0f1a00',
                        fontWeight: 900,
                        fontSize: { xs: '0.75rem', sm: '0.95rem' },
                        letterSpacing: '0.04em',
                      }}
                    >
                      VS
                    </Box>

                    <Stack direction="row" spacing={1} sx={{ alignItems: 'center', justifyContent: 'flex-end' }}>
                      <Box sx={{ textAlign: 'right', minWidth: 0 }}>
                        <Typography sx={{ color: 'text.secondary', fontSize: { xs: '0.58rem', md: '0.68rem' }, letterSpacing: '0.08em' }}>AWAY</Typography>
                        <Typography variant="h3" sx={{ fontWeight: 800, fontSize: { xs: '1.1rem', sm: '1.45rem', md: '1.85rem' }, lineHeight: 1.05, overflowWrap: 'anywhere' }}>{featuredFriendly.recipientTeam}</Typography>
                      </Box>
                      <Avatar sx={{ width: 44, height: 44, bgcolor: 'rgba(250,204,21,0.2)', color: '#ffdf76', fontWeight: 800 }}>
                        {featuredFriendly.recipientTeam.charAt(0).toUpperCase()}
                      </Avatar>
                    </Stack>
                  </Box>
                </Box>

                <Box
                  sx={{
                    display: 'grid',
                    gridTemplateColumns: { xs: '1fr 1fr', md: 'repeat(4, 1fr)' },
                    borderTop: '1px solid rgba(159,176,201,0.08)',
                  }}
                >
                  {[
                    { label: 'Date', value: formatBookingDateTime(featuredFriendly.preferredDate, featuredFriendly.preferredTime) },
                    { label: 'Category', value: 'two team' },
                    { label: 'Contact', value: featuredFriendly.contact },
                    { label: 'Phone', value: featuredFriendly.contact },
                  ].map((item) => (
                    <Box
                      key={`team-dashboard-featured-${item.label}`}
                      sx={{
                        px: 2,
                        py: 1.3,
                        borderRight: { md: '1px solid rgba(159,176,201,0.08)' },
                        '&:last-child': { borderRight: 'none' },
                      }}
                    >
                      <Typography sx={{ color: '#7f88a0', fontSize: '0.72rem' }}>{item.label}</Typography>
                      <Typography sx={{ fontWeight: 700 }}>{item.value}</Typography>
                    </Box>
                  ))}
                </Box>
              </>
            ) : (
              <CardContent>
                <Typography color="text.secondary">No bookings available yet.</Typography>
              </CardContent>
            )}
          </Card>

          <Card
            variant="outlined"
            sx={{
              borderRadius: 2.2,
              borderColor: 'rgba(159,176,201,0.16)',
              bgcolor: 'background.paper',
              minHeight: 290,
            }}
          >
            <CardContent sx={{ height: '100%' }}>
              <Stack direction="row" sx={{ justifyContent: 'space-between', alignItems: 'center', mb: 1.2 }}>
                <Box
                  sx={{
                    width: 28,
                    height: 28,
                    borderRadius: 1,
                    display: 'grid',
                    placeItems: 'center',
                    bgcolor: 'rgba(163,255,0,0.12)',
                    color: '#a3ff00',
                  }}
                >
                  <StarRoundedIcon sx={{ fontSize: '0.92rem' }} />
                </Box>
                <Typography sx={{ color: 'text.secondary', fontSize: '0.76rem' }}>All-time</Typography>
              </Stack>

              <Typography sx={{ color: '#7f88a0', fontSize: '0.82rem' }}>Head to Head Statistics</Typography>
              <Typography variant="h3" sx={{ fontWeight: 800, fontSize: { xs: '1.15rem', md: '1.65rem' }, mt: 0.3 }}>{playedBookingsCount} Games Played</Typography>

              <Box sx={{ display: 'grid', placeItems: 'center', my: 1.8 }}>
                <Box
                  sx={{
                    width: 118,
                    height: 118,
                    borderRadius: '50%',
                    background: `conic-gradient(#a3ff00 ${bookingsWinRate}%, rgba(89,97,126,0.35) 0)`,
                    display: 'grid',
                    placeItems: 'center',
                  }}
                >
                  <Box sx={{ width: 86, height: 86, borderRadius: '50%', bgcolor: 'rgba(13,16,28,0.95)', display: 'grid', placeItems: 'center' }}>
                    <Typography sx={{ fontWeight: 800, fontSize: '1.35rem', color: '#a3ff00' }}>{bookingsWinRate}%</Typography>
                  </Box>
                </Box>
              </Box>

              <Stack spacing={0.8} sx={{ mt: 1.2 }}>
                <Stack direction="row" sx={{ justifyContent: 'space-between' }}>
                  <Typography sx={{ color: '#9ba4bb', fontSize: '0.82rem' }}>● {loggedInTeam ?? 'Home Team'} Wins</Typography>
                  <Typography sx={{ fontWeight: 700 }}>{acceptedBookingsCount}</Typography>
                </Stack>
                <Stack direction="row" sx={{ justifyContent: 'space-between' }}>
                  <Typography sx={{ color: '#9ba4bb', fontSize: '0.82rem' }}>● Opponent Wins</Typography>
                  <Typography sx={{ fontWeight: 700 }}>{declinedBookingsCount}</Typography>
                </Stack>
              </Stack>

              <Button
                fullWidth
                variant="outlined"
                sx={{ mt: 1.6, textTransform: 'none', borderColor: 'rgba(159,176,201,0.2)' }}
                onClick={() => setShowMatchHistory(true)}
              >
                View Match History
              </Button>
            </CardContent>
          </Card>
        </Box>

        <Card
          variant="outlined"
          sx={{
            borderRadius: 2.2,
            borderColor: 'rgba(159,176,201,0.16)',
            bgcolor: 'background.paper',
          }}
        >
          <CardContent>
            <Stack direction="row" sx={{ justifyContent: 'space-between', alignItems: 'center', mb: 1.2 }}>
              <Typography sx={{ fontWeight: 700 }}>Active Tournament Passes</Typography>
              <Typography
                component={Link}
                to="/tournaments"
                state={{ showTournamentList: true }}
                sx={{
                  color: 'text.secondary',
                  fontSize: '0.82rem',
                  textDecoration: 'none',
                  '&:hover': { color: '#d9e1f2' },
                }}
              >
                Manage all
              </Typography>
            </Stack>

            <Box sx={{ display: 'grid', gap: 1, gridTemplateColumns: { xs: '1fr', md: 'repeat(3, 1fr)' } }}>
              {engagedTournaments.length === 0 && (
                <Typography sx={{ color: 'text.secondary', fontSize: '0.86rem', px: 0.2, py: 0.8 }}>
                  No active tournaments for your team yet.
                </Typography>
              )}

              {engagedTournaments.slice(0, 3).map((tournament, index) => {
                const statusText =
                  tournament.status === 'finished'
                    ? `Finished · ${tournament.period}`
                    : tournament.status === 'ongoing'
                    ? `Active now · ${tournament.period}`
                    : tournament.status === 'registration open'
                      ? `Registration open · ${tournament.period}`
                      : `Starts ${tournament.period}`
                const PassIcon = index % 3 === 0
                  ? WorkspacePremiumOutlinedIcon
                  : index % 3 === 1
                    ? EmojiEventsOutlinedIcon
                    : MilitaryTechOutlinedIcon

                return (
                  <Box
                    key={tournament.id}
                    component={Link}
                    to="/tournaments"
                    state={{ openTournamentId: tournament.id }}
                    sx={{
                      border: '1px solid rgba(159,176,201,0.14)',
                      borderRadius: 1.4,
                      px: 1.2,
                      py: 0.9,
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      textDecoration: 'none',
                      color: 'inherit',
                      cursor: 'pointer',
                      background:
                        'linear-gradient(130deg, rgba(255,255,255,0.02), rgba(255,255,255,0.01))',
                      transition: 'border-color 0.2s ease, transform 0.2s ease',
                      '&:hover': {
                        borderColor: 'rgba(163,255,0,0.45)',
                        transform: 'translateY(-1px)',
                      },
                    }}
                  >
                    <Stack direction="row" spacing={0.9} sx={{ alignItems: 'center' }}>
                      <Box
                        sx={{
                          width: 28,
                          height: 28,
                          borderRadius: 1,
                          display: 'grid',
                          placeItems: 'center',
                          bgcolor: 'rgba(163,255,0,0.12)',
                          color: '#a3ff00',
                        }}
                      >
                        <PassIcon sx={{ fontSize: '0.9rem' }} />
                      </Box>
                      <Box>
                        <Typography sx={{ fontWeight: 700, fontSize: '0.88rem' }}>{tournament.name}</Typography>
                        <Typography sx={{ color: 'text.secondary', fontSize: '0.72rem' }}>{statusText}</Typography>
                      </Box>
                    </Stack>
                    <Box sx={{ width: 40, height: 24, borderRadius: 1, bgcolor: 'rgba(255,255,255,0.03)' }} />
                  </Box>
                )
              })}
            </Box>
          </CardContent>
        </Card>

        <Card
          variant="outlined"
          sx={{
            borderRadius: 2.2,
            borderColor: 'rgba(159,176,201,0.16)',
            bgcolor: 'background.paper',
          }}
        >
          <CardContent>
            <Stack direction="row" sx={{ justifyContent: 'space-between', alignItems: 'center', mb: 1.2 }}>
              <Typography sx={{ fontWeight: 700 }}>Available Referees</Typography>
              <Typography sx={{ color: 'text.secondary', fontSize: '0.82rem' }}>
                {refereeOptions.length} Registered
              </Typography>
            </Stack>

            <Box sx={{ display: 'grid', gap: 1, gridTemplateColumns: { xs: '1fr', md: 'repeat(3, 1fr)' } }}>
              {refereeOptions.map((referee) => (
                <Box
                  key={referee.id}
                  sx={{
                    border: '1px solid rgba(159,176,201,0.14)',
                    borderRadius: 1.4,
                    px: 1.2,
                    py: 0.9,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    textDecoration: 'none',
                    color: 'inherit',
                    cursor: 'pointer',
                    background:
                      'linear-gradient(130deg, rgba(255,255,255,0.02), rgba(255,255,255,0.01))',
                    transition: 'border-color 0.2s ease, transform 0.2s ease',
                    '&:hover': {
                      borderColor: 'rgba(163,255,0,0.45)',
                      transform: 'translateY(-1px)',
                    },
                  }}
                >
                  <Stack direction="row" spacing={0.9} sx={{ alignItems: 'center' }}>
                    <Avatar
                      sx={{
                        width: 28,
                        height: 28,
                        borderRadius: 1,
                        display: 'grid',
                        placeItems: 'center',
                        bgcolor: 'rgba(163,255,0,0.12)',
                        color: '#a3ff00',
                        fontSize: '0.85rem',
                        fontWeight: 800,
                      }}
                    >
                      {referee.name.charAt(0)}
                    </Avatar>
                    <Box>
                      <Typography sx={{ fontWeight: 700, fontSize: '0.88rem' }}>{referee.name}</Typography>
                      <Typography sx={{ color: 'text.secondary', fontSize: '0.68rem' }}>Referee</Typography>
                    </Box>
                  </Stack>
                  <Typography sx={{ color: 'text.secondary', fontSize: '0.7rem' }}>→</Typography>
                </Box>
              ))}
            </Box>
          </CardContent>
        </Card>

        <Card
          variant="outlined"
          sx={{
            borderRadius: 2.2,
            borderColor: 'rgba(159,176,201,0.16)',
            bgcolor: 'background.paper',
            overflow: 'hidden',
          }}
        >
          <CardContent>
            <Typography sx={{ color: '#7f88a0', fontSize: '0.95rem', mb: 0.6 }}>
              Season 2026-27 · Premier Division
            </Typography>

            <Stack direction="row" sx={{ justifyContent: 'space-between', alignItems: 'center', mb: 1.8, gap: 1, flexWrap: 'wrap' }}>
              <Typography variant="h3" sx={{ fontWeight: 800, fontSize: { xs: '1.15rem', md: '1.9rem' } }}>
                {sortedBookingFriendlies.length} Active Bookings
              </Typography>

              <Stack direction="row" spacing={1}>
                <TextField
                  select
                  size="small"
                  value={selectedBookingStatusFilter}
                  onChange={(event) => {
                    setSelectedBookingStatusFilter(event.target.value as 'all' | 'accepted' | 'pending' | 'declined')
                    setCurrentBookingPage(1)
                  }}
                  sx={{
                    minWidth: 152,
                    '& .MuiOutlinedInput-root': { bgcolor: 'background.paper' },
                    '& .MuiInputBase-input': { fontSize: '0.86rem' },
                  }}
                  slotProps={{
                    select: {
                      startAdornment: <FilterAltOutlinedIcon sx={{ mr: 0.8, fontSize: '0.95rem', color: 'text.secondary' }} />,
                    },
                  }}
                >
                  <MenuItem value="all">Filter by Field</MenuItem>
                  <MenuItem value="accepted">Accepted</MenuItem>
                  <MenuItem value="pending">Pending</MenuItem>
                  <MenuItem value="declined">Cancelled</MenuItem>
                </TextField>

                <Button
                  variant="outlined"
                  size="small"
                  onClick={() => {
                    setBookingSortDirection((prev) => (prev === 'desc' ? 'asc' : 'desc'))
                    setCurrentBookingPage(1)
                  }}
                  startIcon={<SwapVertOutlinedIcon sx={{ fontSize: '0.95rem' }} />}
                  sx={{
                    borderColor: 'rgba(159,176,201,0.2)',
                    color: 'text.secondary',
                    bgcolor: 'background.paper',
                    textTransform: 'none',
                    fontSize: '0.86rem',
                  }}
                >
                  Sort by Date
                </Button>
              </Stack>
            </Stack>

            <Box sx={{ borderTop: '1px solid rgba(159,176,201,0.12)', borderBottom: '1px solid rgba(159,176,201,0.12)' }}>
              <Box
                sx={{
                  display: 'grid',
                  gridTemplateColumns: '130px minmax(220px, 2.2fr) minmax(160px, 1.4fr) minmax(140px, 1.1fr) minmax(180px, 1.2fr) minmax(140px, 1fr) 80px',
                  alignItems: 'center',
                  px: 1.8,
                  py: 1.25,
                  columnGap: 1,
                  minWidth: 980,
                  color: '#9ea7bf',
                  fontSize: '0.72rem',
                  letterSpacing: '0.08em',
                  textTransform: 'uppercase',
                }}
              >
                <Typography variant="caption" sx={{ color: 'inherit', fontSize: 'inherit', letterSpacing: 'inherit' }}>Match ID</Typography>
                <Typography variant="caption" sx={{ color: 'inherit', fontSize: 'inherit', letterSpacing: 'inherit' }}>Opponents</Typography>
                <Typography variant="caption" sx={{ color: 'inherit', fontSize: 'inherit', letterSpacing: 'inherit' }}>Referee</Typography>
                <Typography variant="caption" sx={{ color: 'inherit', fontSize: 'inherit', letterSpacing: 'inherit' }}>Pitch</Typography>
                <Typography variant="caption" sx={{ color: 'inherit', fontSize: 'inherit', letterSpacing: 'inherit' }}>Date & Time</Typography>
                <Typography variant="caption" sx={{ color: 'inherit', fontSize: 'inherit', letterSpacing: 'inherit' }}>Status</Typography>
                <Typography variant="caption" sx={{ color: 'inherit', fontSize: 'inherit', letterSpacing: 'inherit' }}>Action</Typography>
              </Box>

              <Box sx={{ overflowX: 'auto' }}>
                {pagedBookingFriendlies.length === 0 && (
                  <Typography color="text.secondary" sx={{ px: 1.8, py: 2.5 }}>
                    No booking records match this filter.
                  </Typography>
                )}

                {pagedBookingFriendlies.map((friendly) => {
                  const statusTheme = getBookingStatusColors(friendly.status)
                  const referee = getBookingReferee(friendly.id)

                  return (
                    <Box
                      key={friendly.id}
                      sx={{
                        display: 'grid',
                        gridTemplateColumns: '130px minmax(220px, 2.2fr) minmax(160px, 1.4fr) minmax(140px, 1.1fr) minmax(180px, 1.2fr) minmax(140px, 1fr) 80px',
                        alignItems: 'center',
                        px: 1.8,
                        py: 1.15,
                        columnGap: 1,
                        minWidth: 980,
                        borderTop: '1px solid rgba(159,176,201,0.12)',
                      }}
                    >
                      <Typography sx={{ color: 'text.secondary', fontSize: '0.82rem', letterSpacing: '0.05em' }}>
                        {getBookingMatchId(friendly.id)}
                      </Typography>

                      <Typography sx={{ fontSize: '1rem', fontWeight: 700 }}>
                        {friendly.requesterTeam} <Typography component="span" sx={{ color: 'text.secondary', fontWeight: 500 }}>vs</Typography> {friendly.recipientTeam}
                      </Typography>

                      <Stack direction="row" spacing={0.9} sx={{ alignItems: 'center' }}>
                        <Avatar sx={{ width: 24, height: 24, fontSize: '0.68rem', bgcolor: 'rgba(159,176,201,0.22)' }}>
                          {referee.charAt(0)}
                        </Avatar>
                        <Typography sx={{ fontSize: '0.96rem' }}>{referee}</Typography>
                      </Stack>

                      <Typography sx={{ fontSize: '0.96rem', color: '#a5aec4' }}>
                        {friendly.location}
                      </Typography>

                      <Typography sx={{ fontSize: '0.96rem' }}>
                        {formatBookingDateTime(friendly.preferredDate, friendly.preferredTime)}
                      </Typography>

                      <Chip
                        size="small"
                        label={`● ${getBookingStatusLabel(friendly.status)}`}
                        sx={{
                          width: 'fit-content',
                          color: statusTheme.text,
                          borderColor: statusTheme.border,
                          bgcolor: statusTheme.bg,
                          '& .MuiChip-label': { fontWeight: 700, fontSize: '0.78rem' },
                        }}
                        variant="outlined"
                      />

                      {String(friendly.recipientAccountId) === String(loggedInAccountId) && friendly.status === 'pending' ? (
                        <Stack direction="row" spacing={0.5}>
                          <Button size="small" sx={{ minWidth: 0, px: 0.7 }} onClick={() => void handleAcceptFriendlyFromHub(friendly.id)}>
                            A
                          </Button>
                          <Button size="small" variant="outlined" sx={{ minWidth: 0, px: 0.7 }} onClick={() => void handleDeclineFriendlyFromHub(friendly.id)}>
                            D
                          </Button>
                        </Stack>
                      ) : (
                        <IconButton size="small" sx={{ color: '#a7afc2' }} onClick={() => setSelectedBookingForDetails(friendly.id)}>
                          <EditOutlinedIcon sx={{ fontSize: '0.96rem' }} />
                        </IconButton>
                      )}
                    </Box>
                  )
                })}
              </Box>
            </Box>

            <Stack direction="row" sx={{ justifyContent: 'space-between', alignItems: 'center', mt: 1.6, gap: 1, flexWrap: 'wrap' }}>
              <Typography sx={{ color: 'text.secondary', fontSize: '0.95rem' }}>
                Showing {bookingRangeStart}-{bookingRangeEnd} of {sortedBookingFriendlies.length} bookings
              </Typography>

              <Stack direction="row" spacing={0.6}>
                <IconButton
                  size="small"
                  disabled={currentBookingPage <= 1}
                  onClick={() => setCurrentBookingPage((prev) => Math.max(1, prev - 1))}
                  sx={{
                    border: '1px solid rgba(159,176,201,0.2)',
                    borderRadius: 1,
                    color: '#9ea7bf',
                    width: 32,
                    height: 32,
                  }}
                >
                  <ChevronLeftRoundedIcon fontSize="small" />
                </IconButton>

                {Array.from({ length: bookingTotalPages }, (_, index) => index + 1).map((page) => (
                  <Button
                    key={`team-dashboard-bookings-page-${page}`}
                    size="small"
                    onClick={() => setCurrentBookingPage(page)}
                    sx={{
                      minWidth: 32,
                      height: 32,
                      px: 0,
                      borderRadius: 1,
                      color: currentBookingPage === page ? '#07111f' : '#9ea7bf',
                      bgcolor: currentBookingPage === page ? '#4ce3a3' : 'transparent',
                      border: '1px solid rgba(159,176,201,0.2)',
                      fontWeight: 700,
                    }}
                  >
                    {page}
                  </Button>
                ))}

                <IconButton
                  size="small"
                  disabled={currentBookingPage >= bookingTotalPages}
                  onClick={() => setCurrentBookingPage((prev) => Math.min(bookingTotalPages, prev + 1))}
                  sx={{
                    border: '1px solid rgba(159,176,201,0.2)',
                    borderRadius: 1,
                    color: '#9ea7bf',
                    width: 32,
                    height: 32,
                  }}
                >
                  <ChevronRightRoundedIcon fontSize="small" />
                </IconButton>
              </Stack>
            </Stack>
          </CardContent>
        </Card>

        {/* Booking Details Dialog */}
        <Dialog open={Boolean(selectedBookingForDetails && dashboardFriendlies.find((f) => f.id === selectedBookingForDetails))} onClose={() => setSelectedBookingForDetails(null)} maxWidth="sm" fullWidth>
          {(() => {
            const selectedBooking = dashboardFriendlies.find((f) => f.id === selectedBookingForDetails)
            return (
              <>
                <DialogTitle sx={{ pb: 0, pt: 2.5, textAlign: 'center' }}>
                  <Typography sx={{ color: '#7f88a0', fontSize: '0.7rem', letterSpacing: '0.12em', fontWeight: 700, mb: 1 }}>
                    MATCH CHALLENGE / DETAILS
                  </Typography>
                </DialogTitle>
                <DialogContent sx={{ pt: 2.5 }}>
                  <Stack spacing={2.5}>
                    {/* STATUS & DATE & TIME ROW */}
                    <Box sx={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 3 }}>
                      {/* STATUS */}
                      <Box>
                        <Typography sx={{ color: '#7f88a0', fontSize: '0.75rem', letterSpacing: '0.08em', fontWeight: 700, mb: 0.8 }}>
                          STATUS
                        </Typography>
                        <Chip
                          label={selectedBooking?.status.toUpperCase()}
                          sx={{
                            color: getBookingStatusColors(selectedBooking?.status as 'pending' | 'accepted' | 'declined').text,
                            borderColor: getBookingStatusColors(selectedBooking?.status as 'pending' | 'accepted' | 'declined').border,
                            bgcolor: getBookingStatusColors(selectedBooking?.status as 'pending' | 'accepted' | 'declined').bg,
                          }}
                          variant="outlined"
                        />
                      </Box>
                      {/* DATE & TIME */}
                      <Box>
                        <Typography sx={{ color: '#7f88a0', fontSize: '0.75rem', letterSpacing: '0.08em', fontWeight: 700, mb: 0.8 }}>
                          DATE & TIME
                        </Typography>
                        <Typography sx={{ fontWeight: 500, fontSize: '1rem' }}>
                          {selectedBooking && formatBookingDateTime(selectedBooking.preferredDate, selectedBooking.preferredTime)}
                        </Typography>
                      </Box>
                    </Box>

                    {/* GROUND / VENUE */}
                    <Box>
                      <Typography sx={{ color: '#7f88a0', fontSize: '0.75rem', letterSpacing: '0.08em', fontWeight: 700, mb: 0.8 }}>
                        GROUND / VENUE
                      </Typography>
                      <Typography sx={{ fontWeight: 500, fontSize: '1rem' }}>{selectedBooking?.location}</Typography>
                    </Box>

                    {/* REFEREE */}
                    <Box>
                      <Typography sx={{ color: '#7f88a0', fontSize: '0.75rem', letterSpacing: '0.08em', fontWeight: 700, mb: 0.8 }}>
                        ASSIGNED REFEREE
                      </Typography>
                      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, p: 1.5, border: '1px solid #2a3a52', borderRadius: 1, bgcolor: 'rgba(76, 227, 163, 0.05)' }}>
                        <Avatar sx={{ width: 40, height: 40, bgcolor: '#4ce3a3', fontSize: '1rem' }}>
                          {selectedBooking?.referee ? selectedBooking.referee.charAt(0).toUpperCase() : '?'}
                        </Avatar>
                        <Typography sx={{ fontWeight: 600, fontSize: '1rem' }}>
                          {selectedBooking?.referee || 'Not assigned'}
                        </Typography>
                      </Box>
                    </Box>

                    {/* CONTACT PERSON & CONTACT DETAILS ROW */}
                    <Box sx={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 3 }}>
                      {/* CONTACT PERSON */}
                      <Box>
                        <Typography sx={{ color: '#7f88a0', fontSize: '0.75rem', letterSpacing: '0.08em', fontWeight: 700, mb: 0.8 }}>
                          CONTACT PERSON
                        </Typography>
                        <Typography sx={{ fontWeight: 500, fontSize: '1rem' }}>{selectedBooking?.requesterName}</Typography>
                      </Box>
                      {/* CONTACT DETAILS */}
                      <Box>
                        <Typography sx={{ color: '#7f88a0', fontSize: '0.75rem', letterSpacing: '0.08em', fontWeight: 700, mb: 0.8 }}>
                          CONTACT DETAILS
                        </Typography>
                        <Typography sx={{ fontWeight: 500, fontSize: '1rem' }}>{selectedBooking?.contact}</Typography>
                      </Box>
                    </Box>

                    {/* NOTES / MESSAGE */}
                    <Box>
                      <Typography sx={{ color: '#7f88a0', fontSize: '0.75rem', letterSpacing: '0.08em', fontWeight: 700, mb: 0.8 }}>
                        NOTES / MESSAGE
                      </Typography>
                      <Box
                        sx={{
                          p: 1.5,
                          border: '1px solid #2a3a52',
                          borderRadius: 1,
                          bgcolor: 'rgba(76, 227, 163, 0.05)',
                          minHeight: 80,
                        }}
                      >
                        <Typography sx={{ fontWeight: 500, fontSize: '1rem', whiteSpace: 'pre-wrap', color: '#e0e0e0' }}>
                          {selectedBooking?.note || '(Add more details if needed...)'}
                        </Typography>
                      </Box>
                    </Box>

                    {/* REQUESTING TEAM VS RECEIVING TEAM */}
                    <Box
                      sx={{
                        display: 'grid',
                        gridTemplateColumns: '1fr auto 1fr',
                        gap: 2,
                        alignItems: 'center',
                        p: 2.5,
                        border: '1px solid #2a3a52',
                        borderRadius: 1,
                        bgcolor: 'rgba(76, 227, 163, 0.02)',
                      }}
                    >
                      {/* REQUESTING TEAM */}
                      <Box>
                        <Typography sx={{ color: '#7f88a0', fontSize: '0.75rem', letterSpacing: '0.08em', fontWeight: 700, mb: 1.2 }}>
                          REQUESTING TEAM
                        </Typography>
                        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                          <Avatar sx={{ width: 40, height: 40, bgcolor: '#4ce3a3', fontWeight: 700, fontSize: '1.1rem', color: '#07111f' }} />
                          <Box
                            sx={{
                              px: 1.5,
                              py: 0.8,
                              bgcolor: 'rgba(76, 227, 163, 0.15)',
                              border: '1px solid rgba(76, 227, 163, 0.3)',
                              borderRadius: 1,
                              flex: 1,
                            }}
                          >
                            <Typography sx={{ fontWeight: 700, fontSize: '1.05rem', color: '#4ce3a3' }}>
                              {selectedBooking?.requesterTeam}
                            </Typography>
                          </Box>
                        </Box>
                      </Box>
                      {/* VS */}
                      <Typography sx={{ color: '#7f88a0', fontWeight: 700, fontSize: '0.9rem' }}>VS</Typography>
                      {/* RECEIVING TEAM */}
                      <Box sx={{ textAlign: 'right' }}>
                        <Typography sx={{ color: '#7f88a0', fontSize: '0.75rem', letterSpacing: '0.08em', fontWeight: 700, mb: 1.2 }}>
                          RECEIVING TEAM
                        </Typography>
                        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, justifyContent: 'flex-end' }}>
                          <Box
                            sx={{
                              px: 1.5,
                              py: 0.8,
                              bgcolor: 'rgba(255, 122, 92, 0.15)',
                              border: '1px solid rgba(255, 122, 92, 0.3)',
                              borderRadius: 1,
                              flex: 1,
                            }}
                          >
                            <Typography sx={{ fontWeight: 700, fontSize: '1.05rem', color: '#ff7a5c' }}>
                              {selectedBooking?.recipientTeam}
                            </Typography>
                          </Box>
                          <Avatar sx={{ width: 40, height: 40, bgcolor: '#ff7a5c', fontWeight: 700, fontSize: '1.1rem', color: '#07111f' }} />
                        </Box>
                      </Box>
                    </Box>
                  </Stack>
                </DialogContent>
                <DialogActions sx={{ p: 2, gap: 1, justifyContent: 'flex-end' }}>
                  <Button variant="outlined" onClick={() => setSelectedBookingForDetails(null)}>
                    Close
                  </Button>
                </DialogActions>
              </>
            )
          })()}
        </Dialog>

        {/* Match History Dialog */}
        <Dialog open={showMatchHistory} onClose={() => setShowMatchHistory(false)} maxWidth="md" fullWidth>
          <DialogTitle sx={{ pb: 1, pt: 2.5 }}>
            <Typography sx={{ fontWeight: 800, fontSize: '1.3rem' }}>Match History</Typography>
            <Typography sx={{ color: '#7f88a0', fontSize: '0.85rem', mt: 0.5 }}>
              Head to Head - {loggedInTeam ?? 'Your Team'} vs Opponents
            </Typography>
          </DialogTitle>
          <DialogContent sx={{ pt: 1.5 }}>
            {sortedBookingFriendlies.length === 0 ? (
              <Typography sx={{ color: 'text.secondary', py: 2, textAlign: 'center' }}>
                No match history available.
              </Typography>
            ) : (
              <Stack spacing={1.5}>
                {sortedBookingFriendlies.map((match) => {
                  const statusTheme = getBookingStatusColors(match.status)
                  return (
                    <Box
                      key={match.id}
                      sx={{
                        p: 1.5,
                        border: '1px solid rgba(159,176,201,0.2)',
                        borderRadius: 1.2,
                        bgcolor: 'rgba(159,176,201,0.04)',
                      }}
                    >
                      <Stack spacing={1}>
                        {/* Teams */}
                        <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                          <Typography sx={{ fontWeight: 700, fontSize: '1rem' }}>
                            {match.requesterTeam}
                          </Typography>
                          <Chip
                            size="small"
                            label={`● ${getBookingStatusLabel(match.status)}`}
                            sx={{
                              color: statusTheme.text,
                              borderColor: statusTheme.border,
                              bgcolor: statusTheme.bg,
                              '& .MuiChip-label': { fontWeight: 700, fontSize: '0.75rem' },
                            }}
                            variant="outlined"
                          />
                          <Typography sx={{ fontWeight: 700, fontSize: '1rem' }}>
                            {match.recipientTeam}
                          </Typography>
                        </Box>

                        {/* Date & Location */}
                        <Stack direction="row" spacing={1} sx={{ fontSize: '0.85rem', color: 'text.secondary' }}>
                          <Typography>📅 {formatBookingDateTime(match.preferredDate, match.preferredTime)}</Typography>
                          <Typography>📍 {match.location}</Typography>
                        </Stack>

                        {/* Referee */}
                        <Typography sx={{ fontSize: '0.85rem', color: 'text.secondary' }}>
                          🏆 Referee: {getBookingReferee(match.id)}
                        </Typography>
                      </Stack>
                    </Box>
                  )
                })}
              </Stack>
            )}
          </DialogContent>
          <DialogActions sx={{ p: 2, gap: 1 }}>
            <Button variant="outlined" onClick={() => setShowMatchHistory(false)}>
              Close
            </Button>
          </DialogActions>
        </Dialog>
      </Stack>
      )}

    </Stack>
  )
}
