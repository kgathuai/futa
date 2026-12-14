import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { Alert, Autocomplete, Avatar, Box, Button, Card, CardContent, Chip, Dialog, DialogActions, DialogContent, DialogTitle, MenuItem, Stack, TextField, Typography } from '@mui/material'
import { useLocation, useNavigate, useOutletContext, useSearchParams } from 'react-router-dom'
import { api } from '../lib/api'
import type {
  MatchAnnouncement,
  TournamentAward,
  TournamentAwardOptions,
  TournamentItem,
  TournamentPrize,
  TournamentStats,
  TournamentStatus,
} from '../types'
import { FixturesTab } from '../components/FixturesTab'
import { SportFilterBar } from '../components/SportFilterBar'
import { SPORTS, isIndividualSport } from '../lib/sports'
import { CardSkeleton } from '../components/LoadingSkeleton'
import EmojiEventsIcon from '@mui/icons-material/EmojiEvents'
import { ShareButtons } from '../components/ShareButtons'
import type { TournamentPayment } from '../types'
import { useAutoHide } from '../lib/useAutoHide'
import { getTournamentStatus } from '../lib/tournamentStatus'

interface AuthOutletContext {
  loggedInUser: string | null
  loggedInRole: string | null
  loggedInTeam: string | null
  loggedInSports?: string[]
}


export function TournamentsPage() {
  const { loggedInUser, loggedInRole, loggedInTeam, loggedInSports } = useOutletContext<AuthOutletContext>()
  const location = useLocation()
  const [searchParams] = useSearchParams()
  const navigate = useNavigate()
  const navState = location.state as { openTournamentId?: string; showTournamentList?: boolean } | null
  const showTournamentList = Boolean(navState?.showTournamentList)
  const [selectedSport, setSelectedSport] = useState('All sports')
  const [showNewForm, setShowNewForm] = useState(false)
  const [tournaments, setTournaments] = useState<TournamentItem[]>([])
  const [matches, setMatches] = useState<MatchAnnouncement[]>([])
  const [teamLogosByName, setTeamLogosByName] = useState<Record<string, string | undefined>>({})
  const [selectedTournamentId, setSelectedTournamentId] = useState<string | null>(null)
  const [message, setMessage] = useState('')
  const [isLoadingTournaments, setIsLoadingTournaments] = useState(false)

  const [name, setName] = useState('')
  const [sport, setSport] = useState('Football')
  const [format, setFormat] = useState('Knockout')
  const [venue, setVenue] = useState('')
  const [status, setStatus] = useState<TournamentStatus>('upcoming')
  const [maxTeams, setMaxTeams] = useState<number | ''>(8)
  const [entryFee, setEntryFee] = useState<number | ''>(0)
  const [createTeams, setCreateTeams] = useState<string[]>([])
  const [onlyMySports, setOnlyMySports] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const [editOpen, setEditOpen] = useState(false)
  const [editName, setEditName] = useState('')
  const [editVenue, setEditVenue] = useState('')
  const [editStatus, setEditStatus] = useState<TournamentStatus>('upcoming')
  const [editMaxTeams, setEditMaxTeams] = useState<number | ''>(8)
  const [editFee, setEditFee] = useState<number | ''>(0)
  const [payments, setPayments] = useState<TournamentPayment[]>([])
  const [payPhone, setPayPhone] = useState('')
  const [payMessage, setPayMessage] = useState('')
  const [isPaying, setIsPaying] = useState(false)
  const [activeTab, setActiveTab] = useState<'standings' | 'fixtures' | 'stats'>('standings')
  const [fixtures, setFixtures] = useState<MatchAnnouncement[]>([])
  const [isLoadingFixtures, setIsLoadingFixtures] = useState(false)
  const [statusClock, setStatusClock] = useState(Date.now())
  const [generateError, setGenerateError] = useState('')
  const [manageTeamsOpen, setManageTeamsOpen] = useState(false)
  const [manageTeamsSelection, setManageTeamsSelection] = useState<string[]>([])
  const [isSavingTeams, setIsSavingTeams] = useState(false)
  const [teamsDialogError, setTeamsDialogError] = useState('')
  const [stats, setStats] = useState<TournamentStats | null>(null)
  const [isLoadingStats, setIsLoadingStats] = useState(false)
  const [selectedRound, setSelectedRound] = useState<number | null>(null)
  const [rewardsOpen, setRewardsOpen] = useState(false)
  const [prizeDrafts, setPrizeDrafts] = useState<Array<{ position: string; amount: string; label: string }>>([])
  const [awardDrafts, setAwardDrafts] = useState<
    Array<{ id?: string; title: string; category: 'team' | 'player'; team: string; player: string }>
  >([])
  const [awardOptions, setAwardOptions] = useState<TournamentAwardOptions>({ teams: [], players: [] })
  const [isSavingRewards, setIsSavingRewards] = useState(false)
  const [rewardsError, setRewardsError] = useState('')
  useAutoHide(message, () => setMessage(''))
  useAutoHide(generateError, () => setGenerateError(''))
  const normalizedRole = loggedInRole?.trim().toLowerCase() ?? ''
  const canCreateHere =
    Boolean(loggedInUser) &&
    (normalizedRole === 'tm' ||
      normalizedRole === 'coach' ||
      normalizedRole === 'captain' ||
      normalizedRole === 'admin' ||
      normalizedRole === 'superadmin')
  const canRegisterTeam = Boolean(
    loggedInUser &&
      loggedInTeam &&
      (normalizedRole === 'captain' ||
        normalizedRole === 'tm' ||
        normalizedRole === 'coach' ||
        normalizedRole === 'admin' ||
        normalizedRole === 'superadmin'),
  )

  useEffect(() => {
    const timer = window.setInterval(() => setStatusClock(Date.now()), 60_000)
    return () => window.clearInterval(timer)
  }, [])

  const currentTournaments = useMemo(
    () =>
      tournaments.map((tournament) => ({
        ...tournament,
        status: getTournamentStatus(tournament, statusClock),
      })),
    [tournaments, statusClock],
  )
  const mySports = loggedInSports ?? []

  const filteredTournaments = useMemo(() => {
    const linkedId = searchParams.get('tournament')
    return currentTournaments.filter(
      (t) =>
        (selectedSport === 'All sports' || t.sport === selectedSport) &&
        (!onlyMySports || mySports.length === 0 || mySports.includes(t.sport)) &&
        // Archived tournaments live in the season archive, but a direct link to
        // one still opens its page.
        (!t.archivedAt || t.id === selectedTournamentId || t.id === linkedId),
    )
  }, [currentTournaments, selectedSport, onlyMySports, mySports, selectedTournamentId, searchParams])
  const runningTournaments = useMemo(
    () => filteredTournaments.filter((tournament) => tournament.status === 'ongoing'),
    [filteredTournaments],
  )
  const selectedTournament = useMemo(
    () =>
      selectedTournamentId
        ? filteredTournaments.find((item) => item.id === selectedTournamentId) ?? null
        : null,
    [filteredTournaments, selectedTournamentId],
  )
  const selectedIsIndividual = Boolean(selectedTournament && isIndividualSport(selectedTournament.sport))
  const participantName = selectedIsIndividual
    ? loggedInTeam?.trim() || loggedInUser?.trim() || ''
    : loggedInTeam?.trim() || ''
  const canRegisterSelected = Boolean(loggedInUser) && (selectedIsIndividual || canRegisterTeam)
  const isOwner = Boolean(loggedInTeam && selectedTournament?.ownerTeam === loggedInTeam)
  const canManageRewards = isOwner || normalizedRole === 'admin' || normalizedRole === 'superadmin'
  useEffect(() => {
    if (!selectedTournament) {
      setStats(null)
      setSelectedRound(null)
      return
    }

    let active = true
    setIsLoadingStats(true)
    void api
      .getTournamentStats(selectedTournament.id)
      .then((response) => {
        if (!active) return
        setStats(response)
        setSelectedRound(response.rounds.length ? response.rounds[response.rounds.length - 1].round : null)
      })
      .catch(() => {
        if (active) setStats(null)
      })
      .finally(() => {
        if (active) setIsLoadingStats(false)
      })

    return () => {
      active = false
    }
  }, [selectedTournament])

  const selectedTournamentTeams = useMemo(
    () => selectedTournament?.registeredTeams ?? [],
    [selectedTournament],
  )
  const isTournamentFull = Boolean(
    selectedTournament?.maxTeams && selectedTournamentTeams.length >= selectedTournament.maxTeams,
  )
  const sortedSelectedTournamentTeams = useMemo(
    () =>
      [...new Set(selectedTournamentTeams)].sort((teamA, teamB) =>
        teamA.localeCompare(teamB, undefined, { sensitivity: 'base' }),
      ),
    [selectedTournamentTeams],
  )

  const selectedTournamentStandings = useMemo(() => {
    if (stats?.standings) {
      return stats.standings
    }
    if (!selectedTournament) {
      return [] as Array<{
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
      }>
    }

    const rows = new Map(
      sortedSelectedTournamentTeams.map((teamName) => [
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
          form: [] as Array<'W' | 'D' | 'L'>,
        },
      ]),
    )
    const resultsByTeam = new Map<string, Array<{ kickoff: number; outcome: 'W' | 'D' | 'L' }>>()

    const teamSet = new Set(sortedSelectedTournamentTeams)
    // Only fixtures that belong to this tournament count towards its table.
    const tournamentMatches = matches.filter((match) =>
      match.tournamentId
        ? match.tournamentId === selectedTournament.id
        : match.sport === selectedTournament.sport &&
          teamSet.has(match.homeTeam) &&
          teamSet.has(match.awayTeam),
    )
    const relevantMatches = tournamentMatches.filter((match) =>
      Number.isFinite(match.homeScore) && Number.isFinite(match.awayScore),
    )

    for (const match of relevantMatches) {
      const home = rows.get(match.homeTeam)
      const away = rows.get(match.awayTeam)
      if (!home || !away) {
        continue
      }

      const homeScore = Number(match.homeScore)
      const awayScore = Number(match.awayScore)

      home.played += 1
      away.played += 1
      home.goalsFor += homeScore
      home.goalsAgainst += awayScore
      away.goalsFor += awayScore
      away.goalsAgainst += homeScore

      const kickoffMs = new Date(match.kickoff).getTime() || 0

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

      const pushResult = (teamName: string, outcome: 'W' | 'D' | 'L') => {
        const list = resultsByTeam.get(teamName) ?? []
        list.push({ kickoff: kickoffMs, outcome })
        resultsByTeam.set(teamName, list)
      }
      pushResult(match.homeTeam, homeScore > awayScore ? 'W' : homeScore === awayScore ? 'D' : 'L')
      pushResult(match.awayTeam, awayScore > homeScore ? 'W' : homeScore === awayScore ? 'D' : 'L')
    }

    for (const row of rows.values()) {
      row.goalDifference = row.goalsFor - row.goalsAgainst
      row.form = (resultsByTeam.get(row.team) ?? [])
        .sort((a, b) => b.kickoff - a.kickoff)
        .slice(0, 5)
        .map((entry) => entry.outcome)
    }

    return Array.from(rows.values()).sort((a, b) => {
      if (b.points !== a.points) {
        return b.points - a.points
      }
      if (b.goalDifference !== a.goalDifference) {
        return b.goalDifference - a.goalDifference
      }
      if (b.goalsFor !== a.goalsFor) {
        return b.goalsFor - a.goalsFor
      }
      return a.team.localeCompare(b.team, undefined, { sensitivity: 'base' })
    })
  }, [matches, selectedTournament, sortedSelectedTournamentTeams])

  // Share of this tournament's scheduled fixtures that have a recorded result.
  const selectedTournamentEfficiency = useMemo(() => {
    if (stats) {
      return stats.efficiency
    }
    if (!selectedTournament) {
      return 0
    }

    const teamSet = new Set(sortedSelectedTournamentTeams)
    const scheduled = matches.filter((match) =>
      match.tournamentId
        ? match.tournamentId === selectedTournament.id
        : match.sport === selectedTournament.sport &&
          teamSet.has(match.homeTeam) &&
          teamSet.has(match.awayTeam),
    )
    if (scheduled.length === 0) {
      return 0
    }

    const completed = scheduled.filter(
      (match) => Number.isFinite(match.homeScore) && Number.isFinite(match.awayScore),
    ).length

    return Math.round((completed / scheduled.length) * 100)
  }, [matches, selectedTournament, sortedSelectedTournamentTeams])
  const estimatedPrizePool = useMemo(() => {
    const configured = selectedTournament?.prizes ?? []
    if (configured.length > 0) {
      return configured.reduce((sum, prize) => sum + (Number(prize.amount) || 0), 0)
    }
    const base = 5000
    const perTeam = 750
    return base + selectedTournamentTeams.length * perTeam
  }, [selectedTournament, selectedTournamentTeams.length])
  // MVP = best goals + assists contribution across this tournament's fixtures.
  const mvpPreview = useMemo(() => {
    if (stats) {
      return stats.mvp
    }
    if (!selectedTournament) {
      return null
    }

    const tournamentMatches = matches.filter((match) =>
      match.tournamentId
        ? match.tournamentId === selectedTournament.id
        : match.sport === selectedTournament.sport &&
          sortedSelectedTournamentTeams.includes(match.homeTeam) &&
          sortedSelectedTournamentTeams.includes(match.awayTeam),
    )

    const tally = new Map<string, { team: string; goals: number; assists: number }>()
    for (const match of tournamentMatches) {
      for (const goal of match.goals ?? []) {
        const scorer = goal.scorer?.trim()
        const team = goal.team?.trim()
        if (!scorer || !team) {
          continue
        }
        const key = `${team}::${scorer}`
        const entry = tally.get(key) ?? { team, goals: 0, assists: 0 }
        entry.goals += 1
        tally.set(key, entry)

        const assist = goal.assist?.trim()
        if (assist) {
          const assistKey = `${team}::${assist}`
          const assistEntry = tally.get(assistKey) ?? { team, goals: 0, assists: 0 }
          assistEntry.assists += 1
          tally.set(assistKey, assistEntry)
        }
      }
    }

    let best: { team: string; player: string; goals: number; assists: number; score: number } | null = null
    for (const [key, entry] of tally) {
      const player = key.split('::')[1] ?? key
      const score = entry.goals * 3 + entry.assists * 2
      if (!best || score > best.score || (score === best.score && entry.goals > best.goals)) {
        best = { team: entry.team, player, goals: entry.goals, assists: entry.assists, score }
      }
    }

    return best
  }, [matches, selectedTournament, sortedSelectedTournamentTeams])

  const tournamentStats = useMemo(() => {
    if (stats) {
      return { scorers: stats.scorers, assists: stats.assists }
    }
    const scorerMap = new Map<string, { player: string; team: string; goals: number }>()
    const assistMap = new Map<string, { player: string; team: string; assists: number }>()

    for (const fixture of fixtures) {
      for (const goal of fixture.goals ?? []) {
        const scorer = goal.scorer.trim()
        const team = goal.team.trim()
        if (!scorer) {
          continue
        }

        const scorerKey = `${team}::${scorer.toLowerCase()}`
        const scorerRow = scorerMap.get(scorerKey) ?? { player: scorer, team, goals: 0 }
        scorerRow.goals += 1
        scorerMap.set(scorerKey, scorerRow)

        const assist = goal.assist?.trim()
        if (assist) {
          const assistKey = `${team}::${assist.toLowerCase()}`
          const assistRow = assistMap.get(assistKey) ?? { player: assist, team, assists: 0 }
          assistRow.assists += 1
          assistMap.set(assistKey, assistRow)
        }
      }
    }

    return {
      scorers: [...scorerMap.values()]
        .sort((a, b) => b.goals - a.goals || a.player.localeCompare(b.player))
        .slice(0, 10),
      assists: [...assistMap.values()]
        .sort((a, b) => b.assists - a.assists || a.player.localeCompare(b.player))
        .slice(0, 10),
    }
  }, [fixtures])

  const loadTournaments = async () => {
    setIsLoadingTournaments(true)
    try {
      const response = await api.getTournaments()
      setTournaments(response)
      setMessage('')
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Failed to load tournaments.')
    } finally {
      setIsLoadingTournaments(false)
    }
  }

  const loadMatches = async () => {
    try {
      const response = await api.getMatches()
      setMatches(response)
    } catch {
      // Keep tournament page usable even if matches fail to load.
    }
  }

  const loadTeams = async () => {
    try {
      const response = await api.getTeams()
      const next: Record<string, string | undefined> = {}
      for (const team of response.teams) {
        next[team.name] = team.logoUrl
      }
      setTeamLogosByName(next)
    } catch {
      setTeamLogosByName({})
    }
  }

  const handleGenerateFixtures = async () => {
    if (!selectedTournament) return
    const token = api.getToken()
    if (!token) {
      setGenerateError('Please log in to generate fixtures.')
      return
    }
    setGenerateError('')
    try {
      const data = await api.generateFixtures(selectedTournament.id, token)
      setFixtures(data)
    } catch (error) {
      setGenerateError(error instanceof Error ? error.message : 'Failed to generate fixtures.')
    }
  }

  useEffect(() => {
    void loadTournaments()
    void loadMatches()
    void loadTeams()
  }, [])

  // Reset tab + reload fixtures whenever selected tournament changes
  useEffect(() => {
    setActiveTab('standings')
    setFixtures([])
    setGenerateError('')
    if (!selectedTournamentId) return
    let cancelled = false
    setIsLoadingFixtures(true)
    api.getFixtures(selectedTournamentId)
      .then((data) => { if (!cancelled) setFixtures(data) })
      .catch(() => { if (!cancelled) setFixtures([]) })
      .finally(() => { if (!cancelled) setIsLoadingFixtures(false) })
    return () => { cancelled = true }
  }, [selectedTournamentId])

  useEffect(() => {
    const targetId = navState?.openTournamentId
    if (!targetId || tournaments.length === 0) {
      return
    }

    const targetTournament = tournaments.find((item) => item.id === targetId)
    if (!targetTournament) {
      return
    }

    setSelectedTournamentId(targetTournament.id)
    setSelectedSport(targetTournament.sport)
  }, [navState, tournaments])

  useEffect(() => {
    if (showTournamentList) {
      setSelectedSport('All sports')
    }
  }, [showTournamentList])

  // Deep links such as /tournaments?tournament=<id> open the detail view.
  useEffect(() => {
    if (!selectedTournament || !loggedInUser) {
      setPayments([])
      return
    }

    const token = api.getToken()
    if (!token) {
      return
    }

    let active = true
    void api
      .getTournamentPayments(selectedTournament.id, token)
      .then((response) => {
        if (active) {
          setPayments(response.payments)
        }
      })
      .catch(() => undefined)

    return () => {
      active = false
    }
  }, [selectedTournament, loggedInUser])

  useEffect(() => {
    const linkedId = searchParams.get('tournament')
    if (!linkedId || tournaments.length === 0) {
      return
    }

    const linked = tournaments.find((tournament) => tournament.id === linkedId)
    if (linked) {
      setSelectedTournamentId(linked.id)
      setSelectedSport(linked.sport)
    }
  }, [searchParams, tournaments])

  useEffect(() => {
    if (filteredTournaments.length === 0) {
      if (selectedTournamentId !== null) {
        setSelectedTournamentId(null)
      }
      return
    }

    const stillVisible = selectedTournamentId
      ? filteredTournaments.some((item) => item.id === selectedTournamentId)
      : false

    if (!stillVisible) {
      setSelectedTournamentId(filteredTournaments[0].id)
    }
  }, [filteredTournaments, selectedTournamentId])

  const openEditTournament = () => {
    if (!selectedTournament) {
      return
    }
    setEditName(selectedTournament.name)
    setEditVenue(selectedTournament.venue)
    setEditStatus(selectedTournament.status)
    setEditMaxTeams(selectedTournament.maxTeams ?? 8)
    setEditFee(selectedTournament.entryFee ?? 0)
    setEditOpen(true)
  }

  const handleSaveTournament = async () => {
    if (!selectedTournament) {
      return
    }
    const token = api.getToken()
    if (!token) {
      setMessage('Log in again to edit this tournament.')
      return
    }

    try {
      const updated = await api.updateTournament(
        selectedTournament.id,
        {
          name: editName,
          venue: editVenue,
          status: editStatus,
          maxTeams: editMaxTeams === '' ? undefined : Number(editMaxTeams),
          entryFee: editFee === '' ? 0 : Number(editFee),
        },
        token,
      )
      setTournaments((prev) => prev.map((t) => (t.id === updated.id ? updated : t)))
      setEditOpen(false)
      setMessage('Tournament updated.')
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Could not update the tournament.')
    }
  }

  const handleConfirmAvailability = async (status: 'accepted' | 'declined') => {
    if (!selectedTournament) {
      return
    }
    const token = api.getToken()
    if (!token) {
      setMessage('Log in with your team account to confirm.')
      return
    }

    setConfirming(true)
    try {
      const response = await api.confirmTournamentAvailability(selectedTournament.id, status, token)
      setTournaments((prev) =>
        prev.map((tournament) =>
          tournament.id === selectedTournament.id
            ? { ...tournament, teamConfirmations: response.teamConfirmations as typeof tournament.teamConfirmations }
            : tournament,
        ),
      )
      setMessage(status === 'accepted' ? 'Availability confirmed.' : 'Organiser notified that you cannot take part.')
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Could not save your response.')
    } finally {
      setConfirming(false)
    }
  }

  const handlePayEntry = async () => {
    if (!selectedTournament) {
      return
    }

    const token = api.getToken()
    if (!token) {
      setPayMessage('Log in with your team account to pay.')
      return
    }

    setIsPaying(true)
    setPayMessage('')
    try {
      const response = await api.payTournamentEntry(selectedTournament.id, payPhone.trim(), token)
      setPayMessage(response.mpesa?.message ?? response.message ?? 'Payment recorded.')
      if (response.payment) {
        setPayments((prev) => [response.payment as TournamentPayment, ...prev])
      }
    } catch (error) {
      setPayMessage(error instanceof Error ? error.message : 'Could not start that payment.')
    } finally {
      setIsPaying(false)
    }
  }

  const handleConfirmPayment = async (paymentId: string) => {
    const token = api.getToken()
    if (!token) {
      return
    }

    try {
      const response = await api.confirmTournamentPayment(paymentId, token)
      setPayments((prev) => prev.map((payment) => (payment.id === paymentId ? response.payment : payment)))
      setPayMessage('Payment confirmed and the team registered.')
      const refreshed = await api.getTournaments()
      setTournaments(refreshed)
    } catch (error) {
      setPayMessage(error instanceof Error ? error.message : 'Could not confirm that payment.')
    }
  }

  const handleCreateTournament = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()

    const safeName = name.trim()
    const safeVenue = venue.trim()
    const parsedMaxTeams = maxTeams === '' ? undefined : Number(maxTeams)
    if (!safeName || !safeVenue) {
      setMessage('Please complete all required tournament fields.')
      return
    }

    if (parsedMaxTeams === undefined || parsedMaxTeams < 2) {
      setMessage('Enter the maximum number of teams (at least 2).')
      return
    }

    const token = api.getToken()
    if (!token) {
      setMessage('Please log in before creating a tournament.')
      return
    }

    try {
      const createdTournament = await api.createTournament(
        {
          sport,
          format: format.trim(),
          name: safeName,
          period: 'TBD',
          venue: safeVenue,
          status,
          maxTeams: parsedMaxTeams,
          entryFee: entryFee === '' ? 0 : Math.max(0, Math.floor(Number(entryFee))),
          registeredTeams: createTeams,
        },
        token,
      )

      setTournaments((prev) => [createdTournament, ...prev])
      setShowNewForm(false)
      setCreateTeams([])
      setMessage('Tournament created successfully.')
      navigate('/')
      window.scrollTo({ top: 0, behavior: 'smooth' })
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Failed to create tournament.')
      return
    }

    setName('')
    setSport('Football')
    setFormat('Knockout')
    setVenue('')
    setStatus('upcoming')
    setMaxTeams(8)
  }

  const handleRegisterTeam = async () => {
    if (!selectedTournament) {
      return
    }

    if (!canRegisterSelected || !participantName) {
      setMessage(
        selectedIsIndividual
          ? 'Log in to join this individual tournament.'
          : 'Only logged in captain, TM, or coach can register a team.',
      )
      return
    }

    const token = api.getToken()
    if (!token) {
      setMessage('Please log in before registering your team.')
      return
    }

    try {
      const updatedTournament = await api.registerTournamentTeam(selectedTournament.id, token)
      setTournaments((prev) => prev.map((item) => (item.id === updatedTournament.id ? updatedTournament : item)))
      await loadMatches()
      setMessage(selectedIsIndividual ? 'You are registered for this tournament.' : 'Team registered successfully.')
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Failed to register team.')
    }
  }

  const availableTeams = useMemo(() => {
    const names = new Set(Object.keys(teamLogosByName))
    for (const teamName of selectedTournament?.registeredTeams ?? []) {
      if (teamName.trim()) {
        names.add(teamName.trim())
      }
    }
    return [...names].sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }))
  }, [selectedTournament, teamLogosByName])

  const openRewards = async () => {
    if (!selectedTournament) {
      return
    }
    setRewardsError('')
    setPrizeDrafts(
      (selectedTournament.prizes ?? []).map((prize) => ({
        position: String(prize.position),
        amount: String(prize.amount),
        label: prize.label ?? '',
      })),
    )
    setAwardDrafts(
      (selectedTournament.awards ?? []).map((award) => ({
        id: award.id,
        title: award.title,
        category: award.category,
        team: award.team ?? '',
        player: award.player ?? '',
      })),
    )
    setRewardsOpen(true)
    try {
      const options = await api.getTournamentAwardOptions(selectedTournament.id)
      setAwardOptions(options)
    } catch {
      setAwardOptions({ teams: selectedTournament.registeredTeams ?? [], players: [] })
    }
  }

  const fillPrizePositions = () => {
    const count = Math.max(1, Math.min(20, (selectedTournament?.registeredTeams ?? []).length || 8))
    setPrizeDrafts(
      Array.from({ length: count }, (_, index) => ({
        position: String(index + 1),
        amount: prizeDrafts[index]?.amount ?? '',
        label: prizeDrafts[index]?.label ?? '',
      })),
    )
  }

  const handleSaveRewards = async () => {
    if (!selectedTournament) {
      return
    }
    const token = api.getToken()
    if (!token) {
      setRewardsError('Please log in again.')
      return
    }

    const prizes: TournamentPrize[] = []
    const seen = new Set<number>()
    for (const draft of prizeDrafts) {
      if (!draft.position.trim() && !draft.amount.trim()) {
        continue
      }
      const position = Number(draft.position)
      const amount = Number(draft.amount)
      if (!Number.isInteger(position) || position < 1 || position > 50 || seen.has(position)) {
        setRewardsError('Each prize needs a unique finishing position between 1 and 50.')
        return
      }
      if (!Number.isFinite(amount) || amount < 0) {
        setRewardsError('Prize amounts must be zero or more.')
        return
      }
      seen.add(position)
      prizes.push({
        position,
        amount: Math.round(amount),
        ...(draft.label.trim() ? { label: draft.label.trim() } : {}),
      })
    }
    prizes.sort((a, b) => a.position - b.position)

    const awards: TournamentAward[] = []
    for (const draft of awardDrafts) {
      const title = draft.title.trim()
      if (!title) {
        setRewardsError('Every award needs a title.')
        return
      }
      if (!draft.team.trim()) {
        setRewardsError(`Pick a registered team for "${title}".`)
        return
      }
      if (draft.category === 'player' && !draft.player.trim()) {
        setRewardsError(`Pick a player for "${title}".`)
        return
      }
      awards.push({
        id: draft.id ?? `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        title,
        category: draft.category,
        team: draft.team,
        ...(draft.category === 'player' ? { player: draft.player.trim() } : {}),
      })
    }

    setIsSavingRewards(true)
    setRewardsError('')
    try {
      const savedPrizes = await api.saveTournamentPrizes(selectedTournament.id, prizes, token)
      const savedAwards = await api.saveTournamentAwards(selectedTournament.id, awards, token)
      setTournaments((prev) =>
        prev.map((item) =>
          item.id === selectedTournament.id
            ? { ...item, prizes: savedPrizes, awards: savedAwards }
            : item,
        ),
      )
      setRewardsOpen(false)
      setMessage('Prizes and awards saved.')
    } catch (error) {
      setRewardsError(error instanceof Error ? error.message : 'Could not save the rewards.')
    } finally {
      setIsSavingRewards(false)
    }
  }

  const openManageTeams = () => {
    if (!selectedTournament) {
      return
    }
    setManageTeamsSelection(selectedTournament.registeredTeams)
    setTeamsDialogError('')
    setManageTeamsOpen(true)
  }

  const handleSaveTeams = async () => {
    if (!selectedTournament) {
      return
    }

    const token = api.getToken()
    if (!token) {
      setTeamsDialogError('Please log in.')
      return
    }

    if (manageTeamsSelection.length < 2) {
      setTeamsDialogError('Select at least 2 teams.')
      return
    }

    setIsSavingTeams(true)
    try {
      const updated = await api.setTournamentTeams(
        selectedTournament.id,
        manageTeamsSelection,
        token,
      )
      setTournaments((prev) => prev.map((item) => (item.id === updated.id ? updated : item)))
      setManageTeamsOpen(false)
      setTeamsDialogError('')
      setMessage('Tournament roster saved.')
      await loadMatches()
    } catch (error) {
      setTeamsDialogError(error instanceof Error ? error.message : 'Failed to save roster.')
    } finally {
      setIsSavingTeams(false)
    }
  }

  const rosterLocked = fixtures.length > 0

  return (
    <Stack spacing={3}>
      <Box>
        <Stack direction="row" spacing={0.7} sx={{ alignItems: 'center', mb: 0.3 }}>
          <EmojiEventsIcon sx={{ fontSize: '0.95rem', color: '#4ce3a3' }} />
          <Typography sx={{ fontSize: '0.54rem', letterSpacing: '0.14em', fontWeight: 800, color: '#5f6a84' }}>
            COMPETITIONS
          </Typography>
        </Stack>
        <Typography
          sx={{ fontSize: { xs: '1.05rem', md: '1.2rem' }, fontWeight: 800, lineHeight: 1.15, letterSpacing: '-0.02em' }}
        >
          Tournaments
        </Typography>
        <Typography sx={{ fontSize: '0.76rem', color: 'text.secondary', mt: 0.3, maxWidth: 680 }}>
          Run a league or knockout: register teams, generate fixtures and let the table update itself as results
          come in.
        </Typography>
      </Box>

      {canCreateHere && showNewForm && (
        <Card variant="outlined">
          <CardContent>
            <Box component="form" onSubmit={handleCreateTournament} sx={{ display: 'grid', gap: 1.4 }}>
              <Typography variant="h6" sx={{ fontWeight: 700 }}>
                Create a new tournament
              </Typography>
              <Typography variant="body2" color="text.secondary">
                Fill in the tournament details below.
              </Typography>

              <TextField
                label="Tournament name"
                value={name}
                onChange={(event) => setName(event.target.value)}
                required
              />

              <TextField
                select
                label="Sport"
                value={sport}
                onChange={(event) => setSport(event.target.value)}
                required
              >
                {SPORTS.map((item) => (
                    <MenuItem key={item} value={item}>
                      {item}
                    </MenuItem>
                  ))}
              </TextField>

              <TextField
                select
                label="Format"
                value={format}
                onChange={(event) => setFormat(event.target.value)}
                required
              >
                {['Knockout', 'League', 'Group+Knockout', 'Round Robin'].map((item) => (
                  <MenuItem key={item} value={item}>
                    {item}
                  </MenuItem>
                ))}
              </TextField>

              <TextField
                label="Venue"
                value={venue}
                onChange={(event) => setVenue(event.target.value)}
                required
              />

              <TextField
                select
                label="Status"
                value={status}
                onChange={(event) => setStatus(event.target.value as TournamentStatus)}
                required
              >
                <MenuItem value="upcoming">upcoming</MenuItem>
                <MenuItem value="registration open">registration open</MenuItem>
                <MenuItem value="ongoing">ongoing</MenuItem>
              </TextField>

              <TextField
                label="Max teams"
                type="number"
                value={maxTeams}
                onChange={(event) => {
                  const val = event.target.value
                  setMaxTeams(val === '' ? '' : Math.max(2, Math.floor(Number(val))))
                }}
                slotProps={{ htmlInput: { min: 2, step: 1 } }}
                required
                helperText="Minimum 2. Open tournaments close registration at this limit."
              />

              <TextField
                label="Entry fee (Ksh)"
                type="number"
                value={entryFee}
                onChange={(event) => {
                  const val = event.target.value
                  setEntryFee(val === '' ? '' : Math.max(0, Math.floor(Number(val))))
                }}
                slotProps={{ htmlInput: { min: 0, step: 50 } }}
                helperText="0 means free. Paid fees are tracked in the tournament ledger."
              />

              <Autocomplete
                multiple
                size="small"
                options={Object.keys(teamLogosByName).sort()}
                value={createTeams}
                onChange={(_event, value) => setCreateTeams(value)}
                renderInput={(params) => (
                  <TextField
                    {...params}
                    label="Teams taking part (optional)"
                    placeholder="Search registered teams"
                    helperText="Only teams already registered on Kambumbu can be added."
                  />
                )}
              />

              <Stack direction="row" spacing={1}>
                <Button type="submit" variant="contained">
                  Create tournament
                </Button>
                <Button type="button" variant="outlined" onClick={() => setShowNewForm(false)}>
                  Cancel
                </Button>
              </Stack>
            </Box>
          </CardContent>
        </Card>
      )}

      {message && (
        <Alert severity="info" onClose={() => setMessage('')}>
          {message}
        </Alert>
      )}

      {canCreateHere && (
        <Stack direction="row" sx={{ justifyContent: 'flex-end' }}>
          <Button
            variant="contained"
            onClick={() => setShowNewForm((prev) => !prev)}
            sx={{ fontWeight: 800 }}
          >
            {showNewForm ? 'Close form' : '+ Create tournament'}
          </Button>
        </Stack>
      )}

      <SportFilterBar selected={selectedSport} onSelect={setSelectedSport} />

      {mySports.length > 0 && (
        <Stack direction="row" spacing={0.8} sx={{ alignItems: 'center' }}>
          <Chip
            size="small"
            label={onlyMySports ? 'My sports only' : 'My sports'}
            color={onlyMySports ? 'primary' : 'default'}
            variant={onlyMySports ? 'filled' : 'outlined'}
            onClick={() => setOnlyMySports((prev) => !prev)}
          />
          <Typography sx={{ fontSize: '0.66rem', color: 'text.secondary' }}>{mySports.join(' · ')}</Typography>
        </Stack>
      )}

      {isLoadingTournaments && <CardSkeleton count={3} />}
      {!isLoadingTournaments && filteredTournaments.length === 0 && (
        <Card variant="outlined" sx={{ borderRadius: 2.2, borderStyle: 'dashed', borderColor: 'rgba(63,163,77,0.4)' }}>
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
                bgcolor: 'rgba(63,163,77,0.12)',
                border: '1px solid rgba(63,163,77,0.4)',
                color: 'primary.main',
              }}
            >
              <EmojiEventsIcon sx={{ fontSize: '1.6rem' }} />
            </Box>

            <Typography sx={{ fontWeight: 800, fontSize: { xs: '0.92rem', md: '1.05rem' }, mb: 0.6 }}>
              {selectedSport === 'All sports'
                ? 'No tournaments yet — host the first one'
                : `No ${selectedSport.toLowerCase()} tournaments yet`}
            </Typography>

            <Typography sx={{ color: 'text.secondary', fontSize: { xs: '0.76rem', md: '0.82rem' }, maxWidth: 470, mx: 'auto', mb: 2 }}>
              A tournament gives your community something to chase. Pick the sport, format and venue, invite
              registered teams, and Kambumbu generates the fixtures and tracks the table for you.
            </Typography>

            <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1} sx={{ justifyContent: 'center', alignItems: 'center' }}>
              {canCreateHere ? (
                <Button variant="contained" onClick={() => setShowNewForm(true)} sx={{ fontSize: '0.76rem' }}>
                  Create a tournament
                </Button>
              ) : loggedInUser ? (
                <Button variant="contained" onClick={() => navigate('/team')} sx={{ fontSize: '0.76rem' }}>
                  Browse teams
                </Button>
              ) : (
                <>
                  <Button
                    variant="contained"
                    onClick={() => document.querySelector<HTMLButtonElement>('[aria-label="Account"]')?.click()}
                    sx={{ fontSize: '0.76rem' }}
                  >
                    Sign in to create one
                  </Button>
                  <Button variant="outlined" onClick={() => navigate('/team')} sx={{ fontSize: '0.76rem' }}>
                    Browse teams
                  </Button>
                </>
              )}
              {selectedSport !== 'All sports' && (
                <Button variant="text" onClick={() => setSelectedSport('All sports')} sx={{ fontSize: '0.76rem' }}>
                  Show all sports
                </Button>
              )}
            </Stack>
          </CardContent>
        </Card>
      )}

      {!isLoadingTournaments && filteredTournaments.length > 0 && (
        <Card
          variant="outlined"
          sx={{
            borderColor: 'rgba(173,255,15,0.35)',
            bgcolor: 'background.paper',
          }}
        >
          <CardContent>
            <Typography sx={{ fontWeight: 700, mb: 1.2 }}>Running Tournaments</Typography>
            {runningTournaments.length === 0 ? (
              <Typography color="text.secondary" sx={{ fontSize: '0.84rem' }}>
                Nothing is live right now — the upcoming brackets are listed below.
              </Typography>
            ) : (
            <Stack spacing={1}>
              {runningTournaments.map((item) => (
                <Box
                  key={`running-tournament-${item.id}`}
                  onClick={() => setSelectedTournamentId(item.id)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' || event.key === ' ') {
                      event.preventDefault()
                      setSelectedTournamentId(item.id)
                    }
                  }}
                  sx={{
                    border: '1px solid rgba(173,255,15,0.22)',
                    borderRadius: 1.2,
                    px: 1.2,
                    py: 1,
                    display: 'grid',
                    gridTemplateColumns: { xs: '1fr auto', md: 'minmax(0, 2fr) minmax(0, 1fr) auto' },
                    gap: 1,
                    alignItems: 'center',
                    cursor: 'pointer',
                    '&:hover': { borderColor: 'rgba(173,255,15,0.65)' },
                  }}
                >
                  <Box>
                    <Typography sx={{ fontWeight: 700 }}>{item.name}</Typography>
                    <Typography sx={{ color: 'text.secondary', fontSize: '0.8rem' }}>{item.period}</Typography>
                  </Box>
                  <Typography sx={{ color: 'text.secondary', fontSize: '0.86rem', display: { xs: 'none', md: 'block' } }}>
                    {item.sport} · {item.format}
                  </Typography>
                  <Chip label="ongoing" size="small" color="success" />
                </Box>
              ))}
            </Stack>
            )}
          </CardContent>
        </Card>
      )}

      {showTournamentList && filteredTournaments.length > 0 && (
        <Card
          variant="outlined"
          sx={{
            borderColor: 'rgba(170,186,212,0.2)',
            bgcolor: 'background.paper',
          }}
        >
          <CardContent>
            <Typography sx={{ fontWeight: 700, mb: 1.2 }}>All Tournaments</Typography>
            <Stack spacing={1}>
              {filteredTournaments.map((item) => (
                <Box
                  key={`all-tournament-${item.id}`}
                  onClick={() => setSelectedTournamentId(item.id)}
                  sx={{
                    border: '1px solid rgba(159,176,201,0.15)',
                    borderRadius: 1.2,
                    px: 1.2,
                    py: 1,
                    display: 'grid',
                    gridTemplateColumns: { xs: '1fr', md: 'minmax(0, 2fr) minmax(0, 1fr) auto' },
                    gap: 1,
                    alignItems: 'center',
                    cursor: 'pointer',
                    bgcolor: selectedTournamentId === item.id ? 'rgba(173,255,15,0.08)' : 'rgba(255,255,255,0.01)',
                    '&:hover': {
                      borderColor: 'rgba(173,255,15,0.45)',
                    },
                  }}
                >
                  <Box>
                    <Typography sx={{ fontWeight: 700 }}>{item.name}</Typography>
                    <Typography sx={{ color: 'text.secondary', fontSize: '0.8rem' }}>{item.period}</Typography>
                  </Box>
                  <Typography sx={{ color: 'text.secondary', fontSize: '0.86rem' }}>{item.sport} · {item.format}</Typography>
                  <Chip label={item.status} size="small" />
                </Box>
              ))}
            </Stack>
          </CardContent>
        </Card>
      )}

      {selectedTournament && (
        <Dialog open={editOpen} onClose={() => setEditOpen(false)} fullWidth maxWidth="xs">
          <DialogTitle sx={{ fontSize: '0.92rem', fontWeight: 800 }}>Edit tournament</DialogTitle>
          <DialogContent>
            <Stack spacing={1.3} sx={{ mt: 0.5 }}>
              <TextField size="small" label="Name" value={editName} onChange={(event) => setEditName(event.target.value)} />
              <TextField size="small" label="Venue" value={editVenue} onChange={(event) => setEditVenue(event.target.value)} />
              <TextField
                select
                size="small"
                label="Status"
                value={editStatus}
                onChange={(event) => setEditStatus(event.target.value as TournamentStatus)}
              >
                <MenuItem value="upcoming">upcoming</MenuItem>
                <MenuItem value="registration open">registration open</MenuItem>
                <MenuItem value="ongoing">ongoing</MenuItem>
                <MenuItem value="finished">finished</MenuItem>
              </TextField>
              <TextField
                size="small"
                label="Max teams"
                type="number"
                value={editMaxTeams}
                onChange={(event) => setEditMaxTeams(event.target.value === '' ? '' : Number(event.target.value))}
                slotProps={{ htmlInput: { min: 2 } }}
              />
              <TextField
                size="small"
                label="Entry fee (Ksh)"
                type="number"
                value={editFee}
                onChange={(event) => setEditFee(event.target.value === '' ? '' : Number(event.target.value))}
                slotProps={{ htmlInput: { min: 0 } }}
              />
            </Stack>
          </DialogContent>
          <DialogActions>
            <Button size="small" onClick={() => setEditOpen(false)}>
              Cancel
            </Button>
            <Button size="small" variant="contained" onClick={() => void handleSaveTournament()}>
              Save changes
            </Button>
          </DialogActions>
        </Dialog>
      )}

      {!showTournamentList && selectedTournament && (
        <Stack spacing={2}>
          <Card
            variant="outlined"
            sx={{
              borderRadius: 2,
              borderColor: 'rgba(170,186,212,0.2)',
              bgcolor: 'background.paper',
              overflow: 'hidden',
            }}
          >
            <CardContent sx={{ p: { xs: 2, md: 3 } }}>
              <Box sx={{ display: 'grid', gap: 2, gridTemplateColumns: { xs: '1fr', md: '2fr 1fr' } }}>
                <Stack spacing={1.2}>
                  <Stack direction="row" spacing={0.8} sx={{ alignItems: 'center', flexWrap: 'wrap', rowGap: 0.8 }}>
                    <Chip label={selectedTournament.status.toUpperCase()} size="small" sx={{ bgcolor: selectedTournament.status === 'finished' ? '#444958' : '#adff0f', color: selectedTournament.status === 'finished' ? '#f4f7ff' : '#122000', fontWeight: 800, height: { xs: 22, md: 24 }, '& .MuiChip-label': { fontSize: { xs: '0.58rem', md: '0.66rem' }, px: { xs: 0.8, md: 1 } } }} />
                    <Chip
                      label={(selectedTournament.type ?? 'open').toUpperCase()}
                      size="small"
                      sx={{
                        bgcolor: 'rgba(76,227,163,0.1)',
                        color: '#4ce3a3',
                        border: '1px solid rgba(76,227,163,0.3)',
                        fontWeight: 800,
                        height: { xs: 20, md: 22 },
                        '& .MuiChip-label': { fontSize: { xs: '0.54rem', md: '0.6rem' }, px: { xs: 0.7, md: 0.9 } },
                      }}
                    />
                  </Stack>

                  <Stack direction="row" spacing={0.6} sx={{ alignItems: 'center', justifyContent: 'space-between', gap: 1 }}>
                    <Typography variant="h3" sx={{ fontSize: { xs: '0.86rem', md: '1rem' }, fontWeight: 800, lineHeight: 1.2 }}>
                      {selectedTournament.name}
                    </Typography>
                    {isOwner && (
                      <Button size="small" variant="outlined" onClick={openEditTournament} sx={{ fontSize: '0.66rem', py: 0.2, px: 1 }}>
                        Edit
                      </Button>
                    )}
                    {canManageRewards && (
                      <Button
                        size="small"
                        variant="outlined"
                        onClick={() => void openRewards()}
                        sx={{ fontSize: '0.66rem', py: 0.2, px: 1 }}
                      >
                        Prizes &amp; awards
                      </Button>
                    )}
                    <ShareButtons
                      payload={{
                        title: `${selectedTournament.name} — ${selectedTournament.sport}`,
                        text: `${selectedTournament.name} · ${selectedTournament.period} · ${selectedTournament.venue}`,
                        url: `${window.location.origin}/tournaments?tournament=${selectedTournament.id}`,
                      }}
                    />
                  </Stack>

                  <Stack direction="row" spacing={1.5} sx={{ flexWrap: 'wrap', color: 'text.secondary' }}>
                    <Typography sx={{ fontSize: '0.7rem' }}>{selectedTournament.period}</Typography>
                    <Typography sx={{ fontSize: '0.7rem' }}>{selectedTournament.venue}</Typography>
                    <Typography sx={{ fontSize: '0.7rem' }}>{selectedTournamentTeams.length} Teams{selectedTournament.maxTeams ? ` / ${selectedTournament.maxTeams} Max` : ' Participating'}</Typography>
                  </Stack>
                </Stack>

                <Box
                  sx={{
                    border: '1px solid rgba(173,255,15,0.3)',
                    borderRadius: 2,
                    p: 2,
                    bgcolor: 'background.paper',
                    boxShadow: '0 0 30px rgba(173,255,15,0.08)',
                  }}
                >
                  <Typography sx={{ color: 'text.primary', fontWeight: 700, fontSize: '0.72rem', letterSpacing: '0.04em', mb: 0.8 }}>
                    {selectedTournament.status === 'registration open' ? 'REGISTRATION OPEN' : selectedTournament.status === 'finished' ? 'TOURNAMENT FINISHED' : 'TOURNAMENT DESK'}
                  </Typography>
                  <Typography sx={{ color: 'text.secondary', fontSize: '0.68rem', mb: 1.2 }}>
                    {(selectedTournament.type ?? 'open') === 'closed'
                      ? isOwner
                        ? 'Closed tournament — select the teams that will take part.'
                        : 'Closed tournament — the organiser defines the participating teams.'
                      : isTournamentFull
                        ? 'This tournament is full. No more teams can register.'
                        : selectedTournament.status === 'finished'
                          ? 'This tournament has ended. Registration is closed.'
                          : selectedTournament.status === 'registration open'
                            ? 'Spots are available. Register your team now.'
                            : 'Manage participants and keep standings updated.'}
                  </Typography>
                  {selectedTournament.maxTeams && (
                    <Typography sx={{ color: isTournamentFull ? '#f16f77' : '#adff0f', fontSize: '0.72rem', fontWeight: 700, mb: 1.2 }}>
                      {isTournamentFull
                        ? `Full — ${selectedTournament.maxTeams}/${selectedTournament.maxTeams} teams`
                        : `${selectedTournamentTeams.length}/${selectedTournament.maxTeams} teams ${(selectedTournament.type ?? 'open') === 'closed' ? 'selected' : 'registered'}`}
                    </Typography>
                  )}

                  {loggedInTeam && selectedTournamentTeams.includes(loggedInTeam) && (
                    <Stack direction="row" spacing={0.8} sx={{ alignItems: 'center', mb: 1.2, flexWrap: 'wrap', rowGap: 0.6 }}>
                      <Typography sx={{ fontSize: '0.72rem', color: 'text.secondary' }}>
                        Your spot: {selectedTournament.teamConfirmations?.[loggedInTeam] === 'accepted'
                          ? 'confirmed'
                          : selectedTournament.teamConfirmations?.[loggedInTeam] === 'declined'
                            ? 'declined'
                            : 'awaiting your confirmation'}
                      </Typography>
                      <Button
                        size="small"
                        variant="contained"
                        disabled={confirming || selectedTournament.teamConfirmations?.[loggedInTeam] === 'accepted'}
                        onClick={() => void handleConfirmAvailability('accepted')}
                        sx={{ fontSize: '0.66rem', py: 0.2, px: 1 }}
                      >
                        Confirm
                      </Button>
                      <Button
                        size="small"
                        variant="outlined"
                        color="inherit"
                        disabled={confirming || selectedTournament.teamConfirmations?.[loggedInTeam] === 'declined'}
                        onClick={() => void handleConfirmAvailability('declined')}
                        sx={{ fontSize: '0.66rem', py: 0.2, px: 1 }}
                      >
                        Can’t make it
                      </Button>
                    </Stack>
                  )}

                  {isOwner && (
                    <Button
                      fullWidth
                      variant="outlined"
                      onClick={openManageTeams}
                      disabled={selectedTournament.status === 'ongoing' || selectedTournament.status === 'finished' || rosterLocked}
                      sx={{ mb: 1 }}
                    >
                      {rosterLocked ? 'Roster locked (fixtures generated)' : 'Add / manage teams'}
                    </Button>
                  )}

                  {(selectedTournament.type ?? 'open') === 'closed' ? (
                    null
                  ) : (
                    <Button
                      fullWidth
                      variant="contained"
                      onClick={() => void handleRegisterTeam()}
                      disabled={selectedTournament.status !== 'registration open' || !canRegisterSelected || !participantName || selectedTournamentTeams.includes(participantName) || isTournamentFull}
                      
                    >
                      {isTournamentFull ? 'Tournament Full' : selectedTournament.status === 'finished' ? 'Registration Closed' : selectedTournament.status === 'upcoming' ? 'Registration Not Open' : 'Join Tournament'}
                    </Button>
                  )}
                </Box>
              </Box>
            </CardContent>
          </Card>

          <Box sx={{ display: 'grid', gap: 1.4, gridTemplateColumns: { xs: '1fr', md: 'repeat(3, 1fr)' } }}>
            <Card variant="outlined" sx={{ borderColor: 'rgba(170,186,212,0.2)', bgcolor: 'background.paper' }}>
              <CardContent>
                <Typography sx={{ color: 'text.secondary', fontSize: '0.55rem', letterSpacing: '0.07em' }}>TOTAL PRIZE POOL</Typography>
                <Typography sx={{ fontSize: { xs: '0.85rem', md: '1rem' }, fontWeight: 800, mt: 0.2 }}>Ksh {estimatedPrizePool.toLocaleString()}</Typography>
              </CardContent>
            </Card>
            <Card variant="outlined" sx={{ borderColor: 'rgba(170,186,212,0.2)', bgcolor: 'background.paper' }}>
              <CardContent>
                <Typography sx={{ color: 'text.secondary', fontSize: '0.55rem', letterSpacing: '0.07em' }}>TOURNAMENT MVP</Typography>
                <Stack direction="row" spacing={1} sx={{ alignItems: 'center', mt: 0.6 }}>
                  <Avatar sx={{ width: 24, height: 24, fontSize: '0.74rem', bgcolor: 'rgba(173,255,15,0.15)', color: '#adff0f' }}>
                    {(mvpPreview?.team ?? 'N').charAt(0).toUpperCase()}
                  </Avatar>
                  <Box sx={{ minWidth: 0 }}>
                    <Typography sx={{ fontWeight: 700, fontSize: '0.78rem', lineHeight: 1.2 }} noWrap>
                      {mvpPreview?.player ?? 'No data'}
                    </Typography>
                    {mvpPreview && (
                      <Typography sx={{ color: 'text.secondary', fontSize: '0.64rem' }} noWrap>
                        {mvpPreview.team} · {mvpPreview.goals}G {mvpPreview.assists}A
                      </Typography>
                    )}
                  </Box>
                </Stack>
              </CardContent>
            </Card>
            <Card variant="outlined" sx={{ borderColor: 'rgba(170,186,212,0.2)', bgcolor: 'background.paper' }}>
              <CardContent>
                <Typography sx={{ color: 'text.secondary', fontSize: '0.55rem', letterSpacing: '0.07em' }}>MATCH EFFICIENCY</Typography>
                <Typography sx={{ fontSize: { xs: '0.85rem', md: '1rem' }, fontWeight: 800, mt: 0.2 }}>{selectedTournamentEfficiency}%</Typography>
              </CardContent>
            </Card>
          </Box>

          {((selectedTournament.prizes ?? []).length > 0 || (selectedTournament.awards ?? []).length > 0) && (
            <Box sx={{ display: 'grid', gap: 1.4, gridTemplateColumns: { xs: '1fr', md: '1fr 1fr' } }}>
              {(selectedTournament.prizes ?? []).length > 0 && (
                <Card variant="outlined" sx={{ borderColor: 'rgba(173,255,15,0.25)' }}>
                  <CardContent sx={{ p: 1.8, '&:last-child': { pb: 1.8 } }}>
                    <Typography sx={{ fontWeight: 800, fontSize: '0.84rem', mb: 1 }}>Prize money</Typography>
                    <Stack spacing={0.6}>
                      {(selectedTournament.prizes ?? []).map((prize) => (
                        <Stack key={`prize-${prize.position}`} direction="row" sx={{ justifyContent: 'space-between', alignItems: 'center' }}>
                          <Typography sx={{ fontSize: '0.78rem', color: 'text.secondary' }}>
                            {prize.label?.trim() || `${prize.position}${prize.position === 1 ? 'st' : prize.position === 2 ? 'nd' : prize.position === 3 ? 'rd' : 'th'} place`}
                          </Typography>
                          <Typography sx={{ fontSize: '0.82rem', fontWeight: 800, color: '#adff0f' }}>
                            Ksh {Number(prize.amount).toLocaleString()}
                          </Typography>
                        </Stack>
                      ))}
                    </Stack>
                  </CardContent>
                </Card>
              )}
              {(selectedTournament.awards ?? []).length > 0 && (
                <Card variant="outlined" sx={{ borderColor: 'rgba(76,227,163,0.25)' }}>
                  <CardContent sx={{ p: 1.8, '&:last-child': { pb: 1.8 } }}>
                    <Typography sx={{ fontWeight: 800, fontSize: '0.84rem', mb: 1 }}>Awards</Typography>
                    <Stack spacing={0.8}>
                      {(selectedTournament.awards ?? []).map((award) => (
                        <Box key={award.id}>
                          <Typography sx={{ fontSize: '0.66rem', letterSpacing: '0.08em', fontWeight: 800, color: 'text.secondary' }}>
                            {award.title.toUpperCase()}
                          </Typography>
                          <Typography sx={{ fontSize: '0.82rem', fontWeight: 700 }}>
                            {award.category === 'player' ? `${award.player} · ${award.team}` : award.team}
                          </Typography>
                        </Box>
                      ))}
                    </Stack>
                  </CardContent>
                </Card>
              )}
            </Box>
          )}

          {(selectedTournament.entryFee ?? 0) > 0 && (
            <Card variant="outlined">
              <CardContent>
                <Stack direction="row" sx={{ alignItems: 'center', justifyContent: 'space-between', mb: 1 }}>
                  <Typography sx={{ fontWeight: 800, fontSize: '0.84rem' }}>Entry fee & payments</Typography>
                  <Chip
                    size="small"
                    label={`Ksh ${selectedTournament.entryFee}`}
                    sx={{ height: 20, fontSize: '0.62rem', fontWeight: 800, bgcolor: 'rgba(76,227,163,0.16)', color: 'primary.main' }}
                  />
                </Stack>

                {loggedInTeam && !selectedTournamentTeams.includes(loggedInTeam) && (
                  <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1} sx={{ mb: 1.2 }}>
                    <TextField
                      size="small"
                      label="M-Pesa phone"
                      placeholder="2547XXXXXXXX"
                      value={payPhone}
                      onChange={(event) => setPayPhone(event.target.value)}
                      sx={{ maxWidth: 240 }}
                    />
                    <Button variant="contained" size="small" onClick={() => void handlePayEntry()} disabled={isPaying}>
                      {isPaying ? 'Starting…' : `Pay Ksh ${selectedTournament.entryFee}`}
                    </Button>
                  </Stack>
                )}

                {payMessage && (
                  <Typography sx={{ fontSize: '0.72rem', color: 'text.secondary', mb: 1 }}>{payMessage}</Typography>
                )}

                {payments.length === 0 ? (
                  <Typography sx={{ fontSize: '0.74rem', color: 'text.secondary' }}>
                    No payments recorded yet.
                  </Typography>
                ) : (
                  <Stack spacing={0.6}>
                    {payments.map((payment) => (
                      <Stack
                        key={payment.id}
                        direction="row"
                        sx={{
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          border: '1px solid rgba(159,176,201,0.14)',
                          borderRadius: 1.2,
                          px: 1.1,
                          py: 0.6,
                          gap: 1,
                        }}
                      >
                        <Box sx={{ minWidth: 0 }}>
                          <Typography sx={{ fontSize: '0.78rem', fontWeight: 700 }} noWrap>
                            {payment.team} · Ksh {payment.amount}
                          </Typography>
                          <Typography sx={{ fontSize: '0.62rem', color: 'text.secondary' }} noWrap>
                            {new Date(payment.createdAt).toLocaleString()} · {payment.status.toUpperCase()}
                            {payment.receipt ? ` · ${payment.receipt}` : ''}
                          </Typography>
                        </Box>
                        {payment.status !== 'paid' && isOwner && (
                          <Button
                            size="small"
                            variant="outlined"
                            onClick={() => void handleConfirmPayment(payment.id)}
                            sx={{ fontSize: '0.66rem', py: 0.2, px: 1 }}
                          >
                            Confirm paid
                          </Button>
                        )}
                      </Stack>
                    ))}
                  </Stack>
                )}
              </CardContent>
            </Card>
          )}

          {/* Tab switcher */}
          <Stack direction="row" spacing={0.8}>
            {(['standings', 'fixtures', 'stats'] as const).map((tab) => (
              <Button
                key={tab}
                onClick={() => setActiveTab(tab)}
                sx={{
                  fontWeight: 700,
                  fontSize: '0.66rem',
                  textTransform: 'capitalize',
                  px: 1.2,
                  py: 0.35,
                  borderRadius: 1.5,
                  bgcolor: activeTab === tab ? '#4ce3a3' : 'rgba(255,255,255,0.05)',
                  color: activeTab === tab ? '#07111f' : '#8090b0',
                  '&:hover': { bgcolor: activeTab === tab ? '#3ecf92' : 'rgba(255,255,255,0.09)' },
                }}
              >
                {tab === 'standings' ? '📊 Standings' : tab === 'fixtures' ? '📅 Fixtures' : '⚽ Stats'}
              </Button>
            ))}
          </Stack>

          {/* Fixtures tab */}
          {activeTab === 'fixtures' && (
            <Card variant="outlined" sx={{ borderColor: 'rgba(170,186,212,0.2)', bgcolor: 'background.paper' }}>
              <CardContent sx={{ p: { xs: 2, md: 2.4 } }}>
                <FixturesTab
                  tournament={selectedTournament}
                  fixtures={fixtures}
                  isLoading={isLoadingFixtures}
                  isOwner={isOwner}
                  teamLogosByName={teamLogosByName}
                  onGenerate={handleGenerateFixtures}
                  generateError={generateError}
                />
              </CardContent>
            </Card>
          )}

          {/* Standings tab */}
          {activeTab === 'standings' && (
          <Card variant="outlined" sx={{ borderColor: 'rgba(170,186,212,0.2)', bgcolor: 'background.paper' }}>
            <CardContent sx={{ p: 0 }}>
              <Stack direction="row" sx={{ justifyContent: 'space-between', alignItems: 'center', px: 2.2, py: 1.8 }}>
                <Typography variant="h6" sx={{ fontWeight: 800, fontSize: { xs: '0.78rem', md: '0.84rem' } }}>League Standings</Typography>
                <Stack direction="row" spacing={0.9}>
                  <Chip size="small" label="All Groups" sx={{ bgcolor: 'rgba(255,255,255,0.08)', fontSize: '0.56rem', height: 19 }} />
                  <Chip size="small" label="Group A" variant="outlined" sx={{ fontSize: '0.56rem', height: 19 }} />
                  <Chip size="small" label="Group B" variant="outlined" sx={{ fontSize: '0.56rem', height: 19 }} />
                </Stack>
              </Stack>

              {selectedTournamentStandings.length === 0 ? (
                <Typography color="text.secondary" sx={{ px: 2.2, pb: 2.2, fontSize: '0.84rem' }}>
                  Standings will appear once teams register.
                </Typography>
              ) : (
                <>
                  <Box sx={{ borderTop: '1px solid rgba(159,176,201,0.12)', borderBottom: '1px solid rgba(159,176,201,0.12)', overflowX: 'auto' }}>
                    <Box
                      sx={{
                        display: 'grid',
                        gridTemplateColumns: '70px minmax(180px, 1.6fr) repeat(6, 52px) 80px',
                        px: 2.2,
                        py: 1.05,
                        minWidth: 760,
                        color: 'text.secondary',
                        fontSize: '0.55rem',
                        letterSpacing: '0.08em',
                        textTransform: 'uppercase',
                      }}
                    >
                      <Typography variant="caption" sx={{ color: 'inherit', fontSize: 'inherit' }}>Rank</Typography>
                      <Typography variant="caption" sx={{ color: 'inherit', fontSize: 'inherit' }}>Team</Typography>
                      <Typography variant="caption" sx={{ color: 'inherit', fontSize: 'inherit', textAlign: 'center' }}>GP</Typography>
                      <Typography variant="caption" sx={{ color: 'inherit', fontSize: 'inherit', textAlign: 'center' }}>W</Typography>
                      <Typography variant="caption" sx={{ color: 'inherit', fontSize: 'inherit', textAlign: 'center' }}>D</Typography>
                      <Typography variant="caption" sx={{ color: 'inherit', fontSize: 'inherit', textAlign: 'center' }}>L</Typography>
                      <Typography variant="caption" sx={{ color: 'inherit', fontSize: 'inherit', textAlign: 'center' }}>GD</Typography>
                      <Typography variant="caption" sx={{ color: 'inherit', fontSize: 'inherit', textAlign: 'center' }}>PTS</Typography>
                      <Typography variant="caption" sx={{ color: 'inherit', fontSize: 'inherit', textAlign: 'center' }}>Last 5</Typography>
                    </Box>

                    {selectedTournamentStandings.slice(0, 8).map((standing, index) => {
                      const formBadges = standing.form

                      return (
                        <Box
                          key={`standing-inline-${standing.team}`}
                          sx={{
                            display: 'grid',
                            gridTemplateColumns: '70px minmax(180px, 1.6fr) repeat(6, 52px) 80px',
                            px: 2.2,
                            py: 1.15,
                            minWidth: 760,
                            alignItems: 'center',
                            borderTop: index === 0 ? '1px solid rgba(159,176,201,0.1)' : '1px solid rgba(159,176,201,0.08)',
                          }}
                        >
                          <Typography sx={{ color: 'text.primary', fontWeight: 700, fontSize: '0.74rem' }}>0{index + 1}</Typography>
                          <Stack direction="row" spacing={0.8} sx={{ alignItems: 'center' }}>
                            {teamLogosByName[standing.team] ? (
                              <Avatar src={teamLogosByName[standing.team]} sx={{ width: 20, height: 20 }} />
                            ) : (
                              <Avatar sx={{ width: 20, height: 20, fontSize: '0.62rem', bgcolor: 'rgba(173,255,15,0.15)', color: '#adff0f' }}>
                                {standing.team.charAt(0).toUpperCase()}
                              </Avatar>
                            )}
                            <Typography sx={{ fontWeight: 700, fontSize: '0.72rem' }}>{standing.team}</Typography>
                          </Stack>
                          <Typography sx={{ textAlign: 'center', fontSize: '0.72rem' }}>{standing.played}</Typography>
                          <Typography sx={{ textAlign: 'center', fontSize: '0.72rem' }}>{standing.won}</Typography>
                          <Typography sx={{ textAlign: 'center', fontSize: '0.72rem' }}>{standing.drawn}</Typography>
                          <Typography sx={{ textAlign: 'center', fontSize: '0.72rem' }}>{standing.lost}</Typography>
                          <Typography sx={{ textAlign: 'center', color: standing.goalDifference >= 0 ? '#adff0f' : '#f16f77', fontWeight: 700, fontSize: '0.72rem' }}>
                            {standing.goalDifference >= 0 ? `+${standing.goalDifference}` : standing.goalDifference}
                          </Typography>
                          <Typography sx={{ textAlign: 'center', fontWeight: 800, fontSize: '0.72rem' }}>{standing.points}</Typography>
                          <Stack direction="row" spacing={0.4} sx={{ justifyContent: 'center' }}>
                            {formBadges.map((badge, badgeIndex) => (
                              <Box
                                key={`${standing.team}-form-${badgeIndex}`}
                                sx={{
                                  width: 14,
                                  height: 14,
                                  borderRadius: 0.6,
                                  bgcolor: badge === 'W' ? '#2ed598' : badge === 'L' ? '#f16f77' : '#7f8799',
                                  color: '#fff',
                                  fontSize: '0.54rem',
                                  display: 'grid',
                                  placeItems: 'center',
                                  fontWeight: 800,
                                }}
                              >
                                {badge}
                              </Box>
                            ))}
                          </Stack>
                        </Box>
                      )
                    })}
                  </Box>

                  <Box sx={{ py: 1.4, textAlign: 'center' }}>
                    <Typography sx={{ color: '#a8b1c7', fontWeight: 600, fontSize: '0.74rem' }}>
                      View All {selectedTournamentTeams.length} Teams
                    </Typography>
                  </Box>
                </>
              )}
            </CardContent>
          </Card>
          )}

          {/* Stats tab */}
          {activeTab === 'stats' && (
            <Box sx={{ display: 'grid', gap: 1.6, gridTemplateColumns: { xs: '1fr', md: '1fr 1fr' } }}>
              {[
                {
                  title: 'Top scorers',
                  empty: 'No goals recorded yet.',
                  accent: '#adff0f',
                  rows: tournamentStats.scorers.map((row) => ({
                    player: row.player,
                    team: row.team,
                    value: row.goals,
                  })),
                },
                {
                  title: 'Top assists',
                  empty: 'No assists recorded yet.',
                  accent: '#4ce3a3',
                  rows: tournamentStats.assists.map((row) => ({
                    player: row.player,
                    team: row.team,
                    value: row.assists,
                  })),
                },
              ].map((board) => (
                <Card
                  key={board.title}
                  variant="outlined"
                  sx={{ borderColor: 'rgba(170,186,212,0.2)', bgcolor: 'background.paper' }}
                >
                  <CardContent sx={{ p: 0, '&:last-child': { pb: 0 } }}>
                    <Stack
                      direction="row"
                      sx={{
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        px: 2,
                        py: 1.4,
                        borderBottom: '1px solid rgba(159,176,201,0.1)',
                      }}
                    >
                      <Typography sx={{ fontWeight: 800, fontSize: '0.95rem' }}>{board.title}</Typography>
                      <Chip
                        size="small"
                        label={board.title === 'Top scorers' ? 'GOALS' : 'ASSISTS'}
                        sx={{ bgcolor: 'rgba(255,255,255,0.06)', fontSize: '0.6rem', fontWeight: 700 }}
                      />
                    </Stack>

                    {board.rows.length === 0 ? (
                      <Typography sx={{ px: 2, py: 2.4, fontSize: '0.8rem', color: 'text.secondary' }}>
                        {board.empty}
                      </Typography>
                    ) : (
                      board.rows.map((row, index) => (
                        <Box
                          key={`${board.title}-${row.team}-${row.player}`}
                          sx={{
                            display: 'grid',
                            gridTemplateColumns: '34px minmax(0,1fr) auto',
                            gap: 1,
                            alignItems: 'center',
                            px: 2,
                            py: 1,
                            borderTop: index === 0 ? 'none' : '1px solid rgba(159,176,201,0.07)',
                          }}
                        >
                          <Typography sx={{ fontSize: '0.68rem', fontWeight: 800, color: 'text.secondary' }}>
                            {String(index + 1).padStart(2, '0')}
                          </Typography>
                          <Box sx={{ minWidth: 0 }}>
                            <Typography
                              sx={{
                                fontSize: '0.82rem',
                                fontWeight: 700,
                                whiteSpace: 'nowrap',
                                overflow: 'hidden',
                                textOverflow: 'ellipsis',
                              }}
                            >
                              {row.player}
                            </Typography>
                            <Typography
                              sx={{
                                fontSize: '0.64rem',
                                color: 'text.secondary',
                                whiteSpace: 'nowrap',
                                overflow: 'hidden',
                                textOverflow: 'ellipsis',
                              }}
                            >
                              {row.team}
                            </Typography>
                          </Box>
                          <Typography sx={{ fontSize: '0.9rem', fontWeight: 800, color: board.accent }}>
                            {row.value}
                          </Typography>
                        </Box>
                      ))
                    )}
                  </CardContent>
                </Card>
              ))}

              {isLoadingStats ? (
                <Typography sx={{ fontSize: '0.8rem', color: 'text.secondary' }}>
                  Loading tournament statistics…
                </Typography>
              ) : stats ? (
                <>
                  <Box
                    sx={{
                      gridColumn: '1 / -1',
                      display: 'grid',
                      gap: 1,
                      gridTemplateColumns: { xs: 'repeat(2, minmax(0,1fr))', md: 'repeat(4, minmax(0,1fr))' },
                    }}
                  >
                    {[
                      { label: 'MATCHES', value: `${stats.totals.played}/${stats.totals.scheduled}` },
                      { label: 'GOALS', value: stats.totals.goals },
                      { label: 'AVG GOALS / MATCH', value: stats.totals.avgGoalsPerMatch },
                      { label: 'COMPLETION', value: `${stats.efficiency}%` },
                    ].map((tile) => (
                      <Card key={tile.label} variant="outlined" sx={{ borderColor: 'rgba(170,186,212,0.18)' }}>
                        <CardContent sx={{ p: 1.6, '&:last-child': { pb: 1.6 } }}>
                          <Typography sx={{ fontSize: '0.56rem', letterSpacing: '0.1em', fontWeight: 800, color: 'text.secondary' }}>
                            {tile.label}
                          </Typography>
                          <Typography sx={{ fontSize: '1.15rem', fontWeight: 800, mt: 0.2 }}>{tile.value}</Typography>
                        </CardContent>
                      </Card>
                    ))}
                  </Box>

                  {stats.totals.biggestWin && (
                    <Card variant="outlined" sx={{ gridColumn: '1 / -1', borderColor: 'rgba(170,186,212,0.18)' }}>
                      <CardContent sx={{ p: 1.6, '&:last-child': { pb: 1.6 } }}>
                        <Typography sx={{ fontSize: '0.56rem', letterSpacing: '0.1em', fontWeight: 800, color: 'text.secondary' }}>
                          BIGGEST WIN
                        </Typography>
                        <Typography sx={{ fontSize: '0.9rem', fontWeight: 800, mt: 0.3 }}>
                          {stats.totals.biggestWin.homeTeam} {stats.totals.biggestWin.homeScore} –{' '}
                          {stats.totals.biggestWin.awayScore} {stats.totals.biggestWin.awayTeam}
                        </Typography>
                        <Typography sx={{ fontSize: '0.7rem', color: 'text.secondary' }}>
                          Margin {stats.totals.biggestWin.margin} ·{' '}
                          {new Date(stats.totals.biggestWin.kickoff).toLocaleDateString()}
                        </Typography>
                      </CardContent>
                    </Card>
                  )}

                  <Card variant="outlined" sx={{ borderColor: 'rgba(170,186,212,0.18)' }}>
                    <CardContent sx={{ p: 0, '&:last-child': { pb: 0 } }}>
                      <Stack direction="row" sx={{ justifyContent: 'space-between', alignItems: 'center', px: 2, py: 1.3, borderBottom: '1px solid rgba(159,176,201,0.1)' }}>
                        <Typography sx={{ fontWeight: 800, fontSize: '0.9rem' }}>Discipline</Typography>
                        <Chip size="small" label="CARDS" sx={{ bgcolor: 'rgba(255,255,255,0.06)', fontSize: '0.6rem', fontWeight: 700 }} />
                      </Stack>
                      {stats.discipline.length === 0 ? (
                        <Typography sx={{ px: 2, py: 2.2, fontSize: '0.78rem', color: 'text.secondary' }}>
                          No cards recorded yet.
                        </Typography>
                      ) : (
                        stats.discipline.map((row) => (
                          <Box key={row.team} sx={{ display: 'grid', gridTemplateColumns: 'minmax(0,1fr) 44px 44px', gap: 1, px: 2, py: 0.9, borderTop: '1px solid rgba(159,176,201,0.07)' }}>
                            <Typography sx={{ fontSize: '0.8rem', fontWeight: 700 }} noWrap>{row.team}</Typography>
                            <Typography sx={{ fontSize: '0.78rem', textAlign: 'center', color: '#f4b84f' }}>{row.yellow}</Typography>
                            <Typography sx={{ fontSize: '0.78rem', textAlign: 'center', color: '#f16f77' }}>{row.red}</Typography>
                          </Box>
                        ))
                      )}
                    </CardContent>
                  </Card>

                  <Card variant="outlined" sx={{ borderColor: 'rgba(170,186,212,0.18)' }}>
                    <CardContent sx={{ p: 0, '&:last-child': { pb: 0 } }}>
                      <Stack direction="row" sx={{ justifyContent: 'space-between', alignItems: 'center', px: 2, py: 1.3, borderBottom: '1px solid rgba(159,176,201,0.1)' }}>
                        <Typography sx={{ fontWeight: 800, fontSize: '0.9rem' }}>Best defence</Typography>
                        <Chip size="small" label="CLEAN SHEETS" sx={{ bgcolor: 'rgba(255,255,255,0.06)', fontSize: '0.6rem', fontWeight: 700 }} />
                      </Stack>
                      {stats.defence.length === 0 ? (
                        <Typography sx={{ px: 2, py: 2.2, fontSize: '0.78rem', color: 'text.secondary' }}>
                          No completed matches yet.
                        </Typography>
                      ) : (
                        stats.defence.slice(0, 8).map((row) => (
                          <Box key={row.team} sx={{ display: 'grid', gridTemplateColumns: 'minmax(0,1fr) 44px 44px', gap: 1, px: 2, py: 0.9, borderTop: '1px solid rgba(159,176,201,0.07)' }}>
                            <Typography sx={{ fontSize: '0.8rem', fontWeight: 700 }} noWrap>{row.team}</Typography>
                            <Typography sx={{ fontSize: '0.78rem', textAlign: 'center', fontWeight: 800 }}>{row.cleanSheets}</Typography>
                            <Typography sx={{ fontSize: '0.78rem', textAlign: 'center', color: 'text.secondary' }}>{row.goalsAgainst}</Typography>
                          </Box>
                        ))
                      )}
                    </CardContent>
                  </Card>

                  {stats.rounds.length > 0 && (
                    <Card variant="outlined" sx={{ gridColumn: '1 / -1', borderColor: 'rgba(170,186,212,0.18)' }}>
                      <CardContent sx={{ p: 0, '&:last-child': { pb: 0 } }}>
                        <Stack direction="row" sx={{ justifyContent: 'space-between', alignItems: 'center', px: 2, py: 1.3, borderBottom: '1px solid rgba(159,176,201,0.1)', gap: 1, flexWrap: 'wrap' }}>
                          <Typography sx={{ fontWeight: 800, fontSize: '0.9rem' }}>Table by round</Typography>
                          <TextField
                            select
                            size="small"
                            label="After round"
                            value={String(selectedRound ?? '')}
                            onChange={(event) => setSelectedRound(Number(event.target.value))}
                            sx={{ minWidth: 130 }}
                          >
                            {stats.rounds.map((round) => (
                              <MenuItem key={round.round} value={String(round.round)}>
                                Round {round.round}
                              </MenuItem>
                            ))}
                          </TextField>
                        </Stack>
                        {(() => {
                          const round =
                            stats.rounds.find((entry) => entry.round === selectedRound) ??
                            stats.rounds[stats.rounds.length - 1]
                          return (
                            <>
                              <Box sx={{ display: 'grid', gridTemplateColumns: 'minmax(0,1fr) repeat(6, 34px)', gap: 0.6, px: 2, py: 0.8, borderBottom: '1px solid rgba(159,176,201,0.08)' }}>
                                {['TEAM', 'P', 'W', 'D', 'L', 'GD', 'PTS'].map((heading) => (
                                  <Typography key={heading} sx={{ fontSize: '0.56rem', fontWeight: 800, letterSpacing: '0.08em', color: 'text.secondary', textAlign: heading === 'TEAM' ? 'left' : 'center' }}>
                                    {heading}
                                  </Typography>
                                ))}
                              </Box>
                              {round.standings.map((row) => (
                                <Box key={`round-${round.round}-${row.team}`} sx={{ display: 'grid', gridTemplateColumns: 'minmax(0,1fr) repeat(6, 34px)', gap: 0.6, px: 2, py: 0.75, borderTop: '1px solid rgba(159,176,201,0.06)' }}>
                                  <Typography sx={{ fontSize: '0.78rem', fontWeight: 700 }} noWrap>{row.team}</Typography>
                                  <Typography sx={{ fontSize: '0.76rem', textAlign: 'center' }}>{row.played}</Typography>
                                  <Typography sx={{ fontSize: '0.76rem', textAlign: 'center' }}>{row.won}</Typography>
                                  <Typography sx={{ fontSize: '0.76rem', textAlign: 'center' }}>{row.drawn}</Typography>
                                  <Typography sx={{ fontSize: '0.76rem', textAlign: 'center' }}>{row.lost}</Typography>
                                  <Typography sx={{ fontSize: '0.76rem', textAlign: 'center', color: row.goalDifference >= 0 ? '#adff0f' : '#f16f77' }}>
                                    {row.goalDifference >= 0 ? `+${row.goalDifference}` : row.goalDifference}
                                  </Typography>
                                  <Typography sx={{ fontSize: '0.78rem', textAlign: 'center', fontWeight: 800 }}>{row.points}</Typography>
                                </Box>
                              ))}
                            </>
                          )
                        })()}
                      </CardContent>
                    </Card>
                  )}
                </>
              ) : null}
            </Box>
          )}

        </Stack>
      )}

      <Dialog open={manageTeamsOpen} onClose={() => setManageTeamsOpen(false)} fullWidth maxWidth="sm">
        <DialogTitle sx={{ fontSize: '1rem', fontWeight: 800 }}>Manage tournament roster</DialogTitle>
        <DialogContent>
          <Typography sx={{ fontSize: '0.76rem', color: 'text.secondary', mb: 1.4 }}>
            Select the teams that will play.
            {selectedTournament?.maxTeams
              ? ` Up to ${selectedTournament.maxTeams}.`
              : ' You can change this until fixtures are generated.'}
          </Typography>

          <Autocomplete
            multiple
            size="small"
            options={availableTeams}
            value={manageTeamsSelection}
            onChange={(_, value) => {
              const max = selectedTournament?.maxTeams
              setManageTeamsSelection(max ? value.slice(0, max) : value)
            }}
            getOptionDisabled={(option) => {
              const max = selectedTournament?.maxTeams
              return Boolean(
                max &&
                  !manageTeamsSelection.includes(option) &&
                  manageTeamsSelection.length >= max,
              )
            }}
            disableCloseOnSelect
            autoHighlight
            noOptionsText="No registered teams match"
            renderInput={(params) => (
              <TextField {...params} label="Teams" placeholder="Search teams…" />
            )}
            sx={{ '& .MuiAutocomplete-tag': { fontSize: '0.72rem' } }}
          />

          <Typography sx={{ fontSize: '0.68rem', color: 'text.secondary', mt: 1.4 }}>
            {manageTeamsSelection.length} selected
            {selectedTournament?.maxTeams ? ` of ${selectedTournament.maxTeams} max` : ''}
          </Typography>
          <Typography sx={{ fontSize: '0.64rem', color: '#66708a', mt: 0.4 }}>
            Only teams registered in the community can be selected.
          </Typography>

          {teamsDialogError && (
            <Alert severity="error" sx={{ mt: 1.4, fontSize: '0.75rem' }}>
              {teamsDialogError}
            </Alert>
          )}
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setManageTeamsOpen(false)} sx={{ fontSize: '0.75rem' }}>
            Cancel
          </Button>
          <Button
            variant="contained"
            onClick={() => void handleSaveTeams()}
            disabled={isSavingTeams}
            sx={{ fontSize: '0.75rem' }}
          >
            {isSavingTeams ? 'Saving…' : 'Save roster'}
          </Button>
        </DialogActions>
      </Dialog>
      <Dialog open={rewardsOpen} onClose={() => setRewardsOpen(false)} fullWidth maxWidth="sm">
        <DialogTitle sx={{ fontWeight: 800 }}>Prizes &amp; awards</DialogTitle>
        <DialogContent>
          <Stack spacing={1.6}>
            <Box>
              <Stack direction="row" sx={{ alignItems: 'center', justifyContent: 'space-between', mb: 0.8, gap: 1 }}>
                <Typography sx={{ fontWeight: 800, fontSize: '0.86rem' }}>Prize money by position</Typography>
                <Button size="small" variant="text" onClick={fillPrizePositions} sx={{ fontSize: '0.68rem' }}>
                  Fill all positions
                </Button>
              </Stack>
              <Stack spacing={0.8}>
                {prizeDrafts.map((draft, index) => (
                  <Stack key={`prize-draft-${index}`} direction={{ xs: 'column', sm: 'row' }} spacing={0.8}>
                    <TextField
                      label="Position"
                      type="number"
                      size="small"
                      value={draft.position}
                      onChange={(event) =>
                        setPrizeDrafts((prev) =>
                          prev.map((entry, entryIndex) =>
                            entryIndex === index ? { ...entry, position: event.target.value } : entry,
                          ),
                        )
                      }
                      slotProps={{ htmlInput: { min: 1, max: 50 } }}
                      sx={{ width: { xs: '100%', sm: 100 } }}
                    />
                    <TextField
                      label="Label (optional)"
                      size="small"
                      value={draft.label}
                      onChange={(event) =>
                        setPrizeDrafts((prev) =>
                          prev.map((entry, entryIndex) =>
                            entryIndex === index ? { ...entry, label: event.target.value } : entry,
                          ),
                        )
                      }
                      placeholder="Winner"
                      sx={{ flex: 1 }}
                    />
                    <TextField
                      label="Amount (Ksh)"
                      type="number"
                      size="small"
                      value={draft.amount}
                      onChange={(event) =>
                        setPrizeDrafts((prev) =>
                          prev.map((entry, entryIndex) =>
                            entryIndex === index ? { ...entry, amount: event.target.value } : entry,
                          ),
                        )
                      }
                      slotProps={{ htmlInput: { min: 0 } }}
                      sx={{ width: { xs: '100%', sm: 140 } }}
                    />
                    <Button
                      size="small"
                      color="error"
                      onClick={() => setPrizeDrafts((prev) => prev.filter((_, entryIndex) => entryIndex !== index))}
                      sx={{ fontSize: '0.68rem', minWidth: 0 }}
                    >
                      Remove
                    </Button>
                  </Stack>
                ))}
              </Stack>
              <Button
                size="small"
                variant="outlined"
                onClick={() => setPrizeDrafts((prev) => [...prev, { position: String(prev.length + 1), amount: '', label: '' }])}
                sx={{ mt: 0.8, fontSize: '0.7rem' }}
              >
                Add position
              </Button>
            </Box>

            <Box>
              <Typography sx={{ fontWeight: 800, fontSize: '0.86rem', mb: 0.8 }}>Award categories</Typography>
              <Stack spacing={0.9}>
                {awardDrafts.map((draft, index) => {
                  const playerOptions = awardOptions.players
                    .filter((player) => player.team.toLowerCase() === draft.team.toLowerCase())
                    .map((player) => player.name)
                  return (
                    <Box
                      key={`award-draft-${index}`}
                      sx={{ border: '1px solid rgba(159,176,201,0.18)', borderRadius: 1.4, p: 1 }}
                    >
                      <TextField
                        label="Award title"
                        size="small"
                        value={draft.title}
                        onChange={(event) =>
                          setAwardDrafts((prev) =>
                            prev.map((entry, entryIndex) =>
                              entryIndex === index ? { ...entry, title: event.target.value } : entry,
                            ),
                          )
                        }
                        placeholder="Most disciplined team"
                        fullWidth
                      />
                      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={0.8} sx={{ mt: 0.8 }}>
                        <TextField
                          select
                          size="small"
                          label="Awarded to"
                          value={draft.category}
                          onChange={(event) =>
                            setAwardDrafts((prev) =>
                              prev.map((entry, entryIndex) =>
                                entryIndex === index
                                  ? { ...entry, category: event.target.value as 'team' | 'player', player: '' }
                                  : entry,
                              ),
                            )
                          }
                          sx={{ minWidth: 130 }}
                        >
                          <MenuItem value="team">Team</MenuItem>
                          <MenuItem value="player">Player</MenuItem>
                        </TextField>
                        <TextField
                          select
                          size="small"
                          label="Registered team"
                          value={draft.team}
                          onChange={(event) =>
                            setAwardDrafts((prev) =>
                              prev.map((entry, entryIndex) =>
                                entryIndex === index
                                  ? { ...entry, team: event.target.value, player: '' }
                                  : entry,
                              ),
                            )
                          }
                          sx={{ flex: 1 }}
                        >
                          {awardOptions.teams.map((teamName) => (
                            <MenuItem key={teamName} value={teamName}>
                              {teamName}
                            </MenuItem>
                          ))}
                        </TextField>
                        {draft.category === 'player' && (
                          <TextField
                            select
                            size="small"
                            label="Registered player"
                            value={draft.player}
                            onChange={(event) =>
                              setAwardDrafts((prev) =>
                                prev.map((entry, entryIndex) =>
                                  entryIndex === index ? { ...entry, player: event.target.value } : entry,
                                ),
                              )
                            }
                            sx={{ flex: 1 }}
                          >
                            {[...new Set(playerOptions)].map((playerName) => (
                              <MenuItem key={playerName} value={playerName}>
                                {playerName}
                              </MenuItem>
                            ))}
                          </TextField>
                        )}
                        <Button
                          size="small"
                          color="error"
                          onClick={() => setAwardDrafts((prev) => prev.filter((_, entryIndex) => entryIndex !== index))}
                          sx={{ fontSize: '0.68rem', minWidth: 0 }}
                        >
                          Remove
                        </Button>
                      </Stack>
                    </Box>
                  )
                })}
              </Stack>
              <Button
                size="small"
                variant="outlined"
                onClick={() => setAwardDrafts((prev) => [...prev, { title: '', category: 'team', team: '', player: '' }])}
                sx={{ mt: 0.8, fontSize: '0.7rem' }}
              >
                Add award
              </Button>
            </Box>

            {rewardsError && (
              <Alert severity="error" sx={{ fontSize: '0.76rem' }}>
                {rewardsError}
              </Alert>
            )}
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setRewardsOpen(false)} sx={{ fontSize: '0.75rem' }}>
            Cancel
          </Button>
          <Button variant="contained" onClick={() => void handleSaveRewards()} disabled={isSavingRewards} sx={{ fontSize: '0.75rem' }}>
            {isSavingRewards ? 'Saving…' : 'Save prizes & awards'}
          </Button>
        </DialogActions>
      </Dialog>

    </Stack>
  )
}
