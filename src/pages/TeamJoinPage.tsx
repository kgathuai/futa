import { useEffect, useState } from 'react'
import {
  Alert,
  Avatar,
  Box,
  Button,
  Card,
  CardContent,
  Chip,
  Stack,
  ToggleButton,
  ToggleButtonGroup,
  Typography,
} from '@mui/material'
import GroupsOutlinedIcon from '@mui/icons-material/GroupsOutlined'
import { Link, useOutletContext, useParams } from 'react-router-dom'
import { api } from '../lib/api'
import type { TeamInviteInfo } from '../types'

interface AuthOutletContext {
  loggedInUser: string | null
  loggedInTeam: string | null
}

const openAuth = (view: 'login' | 'register') => {
  window.dispatchEvent(new CustomEvent('kambumbu:open-auth', { detail: { view } }))
}

/**
 * Public landing page for a team's share link. Players and fans pick how they
 * want to join, and a team manager approves them and sets their role.
 */
export function TeamJoinPage() {
  const { token = '' } = useParams()
  const { loggedInUser, loggedInTeam } = useOutletContext<AuthOutletContext>()

  const [team, setTeam] = useState<TeamInviteInfo | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [role, setRole] = useState<'player' | 'fan'>('player')
  const [isSending, setIsSending] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')

  useEffect(() => {
    let active = true
    setIsLoading(true)
    setLoadError('')

    void api
      .getTeamInviteInfo(token)
      .then((response) => {
        if (active) {
          setTeam(response.team)
        }
      })
      .catch((err: unknown) => {
        if (active) {
          setLoadError(err instanceof Error ? err.message : 'This team invite link is not valid.')
        }
      })
      .finally(() => {
        if (active) {
          setIsLoading(false)
        }
      })

    return () => {
      active = false
    }
  }, [token])

  const handleJoin = async () => {
    const authToken = api.getToken()
    if (!authToken) {
      setError('Log in or create an account to join this team.')
      return
    }

    setError('')
    setIsSending(true)
    try {
      const response = await api.joinTeamWithInvite(token, role, authToken)
      const teamName = response.teamName ?? team?.name ?? 'the team'
      setMessage(
        response.status === 'pending'
          ? `You already asked to join ${teamName}. A manager still needs to approve it.`
          : `Request sent to ${teamName}. A manager will approve you and give you a role.`,
      )
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not send your join request.')
    } finally {
      setIsSending(false)
    }
  }

  const alreadyMember = Boolean(team && loggedInTeam && loggedInTeam.trim() === team.name.trim())

  return (
    <Stack spacing={2.4} sx={{ maxWidth: 720, mx: 'auto', width: '100%' }}>
      <Card
        variant="outlined"
        sx={{
          borderRadius: 2.4,
          borderColor: 'rgba(76,227,163,0.32)',
          background:
            'linear-gradient(135deg, rgba(76,227,163,0.16) 0%, rgba(20,32,52,0.66) 45%, rgba(13,21,36,0.6) 100%)',
        }}
      >
        <CardContent sx={{ p: { xs: 2.6, md: 3.4 } }}>
          {isLoading ? (
            <Typography sx={{ color: 'text.secondary' }}>Loading the invitation…</Typography>
          ) : loadError ? (
            <Stack spacing={1.2}>
              <Typography sx={{ fontWeight: 800, fontSize: '1.15rem' }}>Invite link not valid</Typography>
              <Typography sx={{ color: 'text.secondary' }}>{loadError}</Typography>
              <Stack direction="row" spacing={1}>
                <Button component={Link} to="/team" variant="outlined">
                  Browse teams
                </Button>
                <Button component={Link} to="/" variant="text">
                  Go home
                </Button>
              </Stack>
            </Stack>
          ) : team ? (
            <Stack spacing={1.6}>
              <Typography sx={{ fontSize: '0.58rem', letterSpacing: '0.16em', fontWeight: 800, color: 'primary.main' }}>
                YOU&apos;RE INVITED TO JOIN
              </Typography>

              <Stack direction="row" spacing={1.4} sx={{ alignItems: 'center' }}>
                <Avatar
                  src={team.logoUrl || undefined}
                  alt={`${team.name} logo`}
                  sx={{
                    width: 58,
                    height: 58,
                    bgcolor: 'rgba(76,227,163,0.16)',
                    color: 'primary.main',
                    fontWeight: 800,
                    border: '1px solid rgba(76,227,163,0.35)',
                  }}
                >
                  {team.name.charAt(0).toUpperCase()}
                </Avatar>
                <Box sx={{ minWidth: 0 }}>
                  <Typography sx={{ fontSize: { xs: '1.4rem', md: '1.8rem' }, fontWeight: 800, lineHeight: 1.1 }}>
                    {team.name}
                  </Typography>
                  <Typography sx={{ color: 'text.secondary', fontSize: '0.82rem' }}>
                    {[team.manager, team.county, team.homeGround].filter(Boolean).join(' · ')}
                  </Typography>
                </Box>
                <Chip
                  label={team.level}
                  size="small"
                  sx={{ ml: 'auto', fontWeight: 800, display: { xs: 'none', sm: 'inline-flex' } }}
                />
              </Stack>

              {team.bio && (
                <Typography sx={{ color: 'text.secondary', fontSize: '0.9rem', lineHeight: 1.6 }}>
                  {team.bio}
                </Typography>
              )}

              {alreadyMember ? (
                <Alert severity="info">You&apos;re already part of {team.name}.</Alert>
              ) : (
                <>
                  <Typography sx={{ fontSize: '0.86rem', color: 'text.secondary' }}>
                    Join as a player to be available for matches, or as a fan to follow the club. A team
                    manager approves the request and sets your final role.
                  </Typography>

                  <ToggleButtonGroup
                    exclusive
                    size="small"
                    value={role}
                    onChange={(_event, value: 'player' | 'fan' | null) => {
                      if (value) {
                        setRole(value)
                      }
                    }}
                    aria-label="Join as"
                    sx={{ alignSelf: 'flex-start' }}
                  >
                    <ToggleButton value="player" sx={{ textTransform: 'none', fontSize: '0.78rem', px: 1.8 }}>
                      Join as player
                    </ToggleButton>
                    <ToggleButton value="fan" sx={{ textTransform: 'none', fontSize: '0.78rem', px: 1.8 }}>
                      Join as fan
                    </ToggleButton>
                  </ToggleButtonGroup>

                  {message && (
                    <Alert severity="success" onClose={() => setMessage('')}>
                      {message}
                    </Alert>
                  )}
                  {error && (
                    <Alert severity="error" onClose={() => setError('')}>
                      {error}
                    </Alert>
                  )}

                  <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.2}>
                    {loggedInUser ? (
                      <Button
                        variant="contained"
                        size="large"
                        onClick={() => void handleJoin()}
                        disabled={isSending}
                        startIcon={<GroupsOutlinedIcon />}
                        sx={{ fontWeight: 800 }}
                      >
                        {isSending ? 'Sending request…' : `Request to join ${team.name}`}
                      </Button>
                    ) : (
                      <>
                        <Button variant="contained" size="large" onClick={() => openAuth('register')} sx={{ fontWeight: 800 }}>
                          Create an account to join
                        </Button>
                        <Button variant="outlined" size="large" onClick={() => openAuth('login')} sx={{ fontWeight: 800 }}>
                          Log in
                        </Button>
                      </>
                    )}
                  </Stack>
                </>
              )}

              <Button component={Link} to="/team" variant="text" size="small" sx={{ alignSelf: 'flex-start', px: 0 }}>
                Browse other teams
              </Button>
            </Stack>
          ) : null}
        </CardContent>
      </Card>
    </Stack>
  )
}
