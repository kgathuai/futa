import { useEffect, useMemo, useState } from 'react'
import {
  Alert,
  Avatar,
  Box,
  Button,
  Card,
  CardContent,
  Chip,
  Stack,
  Typography,
} from '@mui/material'
import ChevronLeftRoundedIcon from '@mui/icons-material/ChevronLeftRounded'
import FmdGoodOutlinedIcon from '@mui/icons-material/FmdGoodOutlined'
import AccessTimeRoundedIcon from '@mui/icons-material/AccessTimeRounded'
import { Link, useParams } from 'react-router-dom'
import { api } from '../lib/api'
import { RowSkeleton } from '../components/LoadingSkeleton'
import { formatMatchLength } from '../lib/matchFormat'
import { getMatchRuntimeStatus, getMatchStatusLabel, hasRecordedScore } from '../lib/matchStatus'
import type { MatchAnnouncement, TeamSummary } from '../types'

/** A club's own sides ("Team A"/"Team B") count as that club too. */
const belongsToClub = (candidate: string, clubName: string) => {
  const value = candidate.trim().toLowerCase()
  const club = clubName.trim().toLowerCase()
  return value === club || value === `${club} a` || value === `${club} b`
}

/**
 * Public team page: who the club is and every match they have played or have
 * coming up. Reached from the Teams directory search results.
 */
export function TeamDetailPage() {
  const { teamName = '' } = useParams()
  const decodedName = decodeURIComponent(teamName)

  const [team, setTeam] = useState<TeamSummary | null>(null)
  const [matches, setMatches] = useState<MatchAnnouncement[]>([])
  const [isLoading, setIsLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    let active = true
    setIsLoading(true)
    setError('')

    void Promise.all([api.getTeams(), api.getMatches()])
      .then(([teamResponse, matchResponse]) => {
        if (!active) return
        const found = teamResponse.teams.find(
          (entry) => entry.name.toLowerCase() === decodedName.toLowerCase(),
        )
        if (!found) {
          setError('Team not found.')
          setTeam(null)
          setMatches([])
          return
        }
        setTeam(found)
        setMatches(
          matchResponse.filter(
            (match) =>
              belongsToClub(match.homeTeam, found.name) || belongsToClub(match.awayTeam, found.name),
          ),
        )
      })
      .catch((failure: unknown) => {
        if (active) setError(failure instanceof Error ? failure.message : 'Could not load this team.')
      })
      .finally(() => {
        if (active) setIsLoading(false)
      })

    return () => {
      active = false
    }
  }, [decodedName])

  const summary = useMemo(() => {
    const played = matches.filter(
      (match) =>
        hasRecordedScore(match.homeScore, match.awayScore) &&
        !(belongsToClub(match.homeTeam, decodedName) && belongsToClub(match.awayTeam, decodedName)),
    )
    let wins = 0
    let draws = 0
    let losses = 0
    let goalsFor = 0
    let goalsAgainst = 0
    const teamKey = decodedName.toLowerCase()
    for (const match of played) {
      const isHome = match.homeTeam.toLowerCase() === teamKey
      const own = Number(isHome ? match.homeScore : match.awayScore)
      const other = Number(isHome ? match.awayScore : match.homeScore)
      goalsFor += own
      goalsAgainst += other
      if (own > other) wins += 1
      else if (own === other) draws += 1
      else losses += 1
    }
    return { played: played.length, wins, draws, losses, goalsFor, goalsAgainst }
  }, [matches, decodedName])

  const sortedMatches = useMemo(
    () =>
      [...matches].sort((a, b) => new Date(b.kickoff).getTime() - new Date(a.kickoff).getTime()),
    [matches],
  )

  const upcoming = sortedMatches.filter((match) => {
    if (match.status === 'declined') return false
    if (hasRecordedScore(match.homeScore, match.awayScore)) return false
    return getMatchRuntimeStatus(match.kickoff, match.durationMinutes, match.homeScore, match.awayScore) !== 'finished'
  })
  const results = sortedMatches.filter((match) => {
    if (hasRecordedScore(match.homeScore, match.awayScore)) return true
    return (
      match.status !== 'pending' &&
      match.status !== 'declined' &&
      getMatchRuntimeStatus(match.kickoff, match.durationMinutes, match.homeScore, match.awayScore) ===
        'finished'
    )
  })

  return (
    <Stack spacing={2.2} sx={{ maxWidth: 980, mx: 'auto', width: '100%' }}>
      <Button
        component={Link}
        to="/team"
        variant="text"
        size="small"
        startIcon={<ChevronLeftRoundedIcon />}
        sx={{ alignSelf: 'flex-start', px: 0, textTransform: 'none' }}
      >
        All teams
      </Button>

      {isLoading ? (
        <RowSkeleton rows={5} />
      ) : error ? (
        <Alert severity="error">{error}</Alert>
      ) : team ? (
        <>
          <Card
            variant="outlined"
            sx={{
              borderRadius: 2.4,
              borderColor: 'rgba(76,227,163,0.28)',
              background:
                'linear-gradient(135deg, rgba(76,227,163,0.12) 0%, rgba(20,32,52,0.6) 55%, rgba(13,21,36,0.7) 100%)',
            }}
          >
            <CardContent sx={{ p: { xs: 2.2, md: 3 } }}>
              <Stack direction="row" spacing={1.6} sx={{ alignItems: 'center' }}>
                <Avatar
                  src={team.logoUrl}
                  alt={`${team.name} logo`}
                  sx={{
                    width: 64,
                    height: 64,
                    borderRadius: 1.8,
                    bgcolor: 'rgba(76,227,163,0.16)',
                    color: '#4ce3a3',
                    fontWeight: 800,
                    border: '1px solid rgba(76,227,163,0.35)',
                  }}
                >
                  {team.name.charAt(0).toUpperCase()}
                </Avatar>
                <Box sx={{ minWidth: 0 }}>
                  <Typography sx={{ fontSize: { xs: '1.35rem', md: '1.8rem' }, fontWeight: 800, lineHeight: 1.1 }}>
                    {team.name}
                  </Typography>
                  <Typography sx={{ color: 'text.secondary', fontSize: '0.82rem', mt: 0.3 }}>
                    {[team.manager, team.county, team.homeGround].filter(Boolean).join(' · ') || 'Community club'}
                  </Typography>
                </Box>
                <Chip
                  label={(team.level ?? 'Amateur').toUpperCase()}
                  size="small"
                  sx={{ ml: 'auto', fontWeight: 800, display: { xs: 'none', sm: 'inline-flex' } }}
                />
              </Stack>

              {team.bio?.trim() && (
                <Typography sx={{ mt: 1.2, color: 'text.secondary', fontSize: '0.88rem', lineHeight: 1.6 }}>
                  {team.bio}
                </Typography>
              )}

              <Box
                sx={{
                  mt: 1.8,
                  display: 'grid',
                  gap: 1,
                  gridTemplateColumns: { xs: 'repeat(3, minmax(0,1fr))', sm: 'repeat(6, minmax(0,1fr))' },
                }}
              >
                {[
                  { label: 'PLAYED', value: summary.played },
                  { label: 'WON', value: summary.wins },
                  { label: 'DRAWN', value: summary.draws },
                  { label: 'LOST', value: summary.losses },
                  { label: 'GF', value: summary.goalsFor },
                  { label: 'GA', value: summary.goalsAgainst },
                ].map((stat) => (
                  <Box key={stat.label}>
                    <Typography sx={{ fontSize: '0.54rem', letterSpacing: '0.1em', fontWeight: 800, color: 'text.secondary' }}>
                      {stat.label}
                    </Typography>
                    <Typography sx={{ fontSize: '1.05rem', fontWeight: 800 }}>{stat.value}</Typography>
                  </Box>
                ))}
              </Box>
            </CardContent>
          </Card>

          <Typography sx={{ fontSize: '0.56rem', letterSpacing: '0.14em', fontWeight: 800, color: 'text.secondary' }}>
            UPCOMING ({upcoming.length})
          </Typography>
          {upcoming.length === 0 ? (
            <Card variant="outlined" sx={{ borderColor: 'rgba(159,176,201,0.14)' }}>
              <CardContent sx={{ py: 3, textAlign: 'center' }}>
                <Typography sx={{ color: 'text.secondary', fontSize: '0.84rem' }}>
                  No upcoming matches for {team.name}.
                </Typography>
              </CardContent>
            </Card>
          ) : (
            <Stack spacing={1}>
              {upcoming.map((match) => (
                <MatchCard key={match.id} match={match} teamName={team.name} />
              ))}
            </Stack>
          )}

          <Typography sx={{ fontSize: '0.56rem', letterSpacing: '0.14em', fontWeight: 800, color: 'text.secondary' }}>
            RESULTS ({results.length})
          </Typography>
          {results.length === 0 ? (
            <Card variant="outlined" sx={{ borderColor: 'rgba(159,176,201,0.14)' }}>
              <CardContent sx={{ py: 3, textAlign: 'center' }}>
                <Typography sx={{ color: 'text.secondary', fontSize: '0.84rem' }}>
                  No recorded results yet.
                </Typography>
              </CardContent>
            </Card>
          ) : (
            <Stack spacing={1}>
              {results.map((match) => (
                <MatchCard key={match.id} match={match} teamName={team.name} />
              ))}
            </Stack>
          )}
        </>
      ) : null}
    </Stack>
  )
}

function MatchCard({ match, teamName }: { match: MatchAnnouncement; teamName: string }) {
  const runtimeStatus = getMatchRuntimeStatus(
    match.kickoff,
    match.durationMinutes,
    match.homeScore,
    match.awayScore,
  )
  const isPending = match.status === 'pending'
  const isDeclined = match.status === 'declined'
  const statusLabel = isPending
    ? 'Awaiting reply'
    : isDeclined
      ? 'Declined'
      : hasRecordedScore(match.homeScore, match.awayScore)
        ? getMatchStatusLabel(runtimeStatus)
        : runtimeStatus === 'finished'
          ? 'Played · no result'
          : getMatchStatusLabel(runtimeStatus)
  const length = formatMatchLength(match)
  const isIntraClub =
    belongsToClub(match.homeTeam, teamName) && belongsToClub(match.awayTeam, teamName)
  const isHome = belongsToClub(match.homeTeam, teamName) && !isIntraClub
  const ownScore = isHome ? match.homeScore : match.awayScore
  const otherScore = isHome ? match.awayScore : match.homeScore
  const outcome =
    isIntraClub || !hasRecordedScore(match.homeScore, match.awayScore)
      ? null
      : Number(ownScore) > Number(otherScore)
        ? 'W'
        : Number(ownScore) === Number(otherScore)
          ? 'D'
          : 'L'

  return (
    <Card variant="outlined" sx={{ borderRadius: 2, borderColor: 'rgba(159,176,201,0.16)' }}>
      <CardContent sx={{ p: 1.8, '&:last-child': { pb: 1.8 } }}>
        <Stack direction="row" spacing={1} sx={{ alignItems: 'center', justifyContent: 'space-between' }}>
          <Typography sx={{ fontSize: '0.58rem', letterSpacing: '0.1em', fontWeight: 800, color: 'text.secondary' }}>
            {match.sport.toUpperCase()} · {match.category.toUpperCase()}
            {length ? ` · ${length.toUpperCase()}` : ''}
          </Typography>
          <Stack direction="row" spacing={0.6} sx={{ alignItems: 'center' }}>
            {outcome && (
              <Chip
                size="small"
                label={outcome}
                sx={{
                  height: 18,
                  fontSize: '0.6rem',
                  fontWeight: 900,
                  bgcolor:
                    outcome === 'W'
                      ? 'rgba(46,213,152,0.16)'
                      : outcome === 'L'
                        ? 'rgba(241,111,119,0.16)'
                        : 'rgba(159,176,201,0.14)',
                  color: outcome === 'W' ? '#2ed598' : outcome === 'L' ? '#f16f77' : 'text.secondary',
                }}
              />
            )}
            <Chip
              size="small"
              label={statusLabel}
              sx={{
                height: 18,
                fontSize: '0.58rem',
                fontWeight: 700,
                bgcolor: isPending ? 'rgba(244,184,79,0.14)' : 'rgba(159,176,201,0.1)',
                color: isPending ? '#f4b84f' : 'text.secondary',
              }}
            />
          </Stack>
        </Stack>

        <Stack direction="row" spacing={1} sx={{ alignItems: 'center', mt: 0.8, flexWrap: 'wrap', rowGap: 0.4 }}>
          <Typography sx={{ fontWeight: 800, fontSize: '0.9rem' }}>{match.homeTeam}</Typography>
          <Typography sx={{ color: 'primary.main', fontWeight: 800 }}>
            {hasRecordedScore(match.homeScore, match.awayScore)
              ? `${match.homeScore} - ${match.awayScore}`
              : 'vs'}
          </Typography>
          <Typography sx={{ fontWeight: 800, fontSize: '0.9rem' }}>{match.awayTeam}</Typography>
        </Stack>

        <Stack direction="row" spacing={1.2} sx={{ mt: 0.7, color: 'text.secondary', flexWrap: 'wrap', rowGap: 0.4 }}>
          <Stack direction="row" spacing={0.4} sx={{ alignItems: 'center' }}>
            <AccessTimeRoundedIcon sx={{ fontSize: 14 }} />
            <Typography sx={{ fontSize: '0.74rem' }}>{new Date(match.kickoff).toLocaleString()}</Typography>
          </Stack>
          <Stack direction="row" spacing={0.4} sx={{ alignItems: 'center' }}>
            <FmdGoodOutlinedIcon sx={{ fontSize: 14 }} />
            <Typography sx={{ fontSize: '0.74rem' }}>{match.venue}</Typography>
          </Stack>
        </Stack>
      </CardContent>
    </Card>
  )
}
