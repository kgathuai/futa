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
  TextField,
  ToggleButton,
  ToggleButtonGroup,
  Typography,
} from '@mui/material'
import PersonAddAltRoundedIcon from '@mui/icons-material/PersonAddAltRounded'
import { Link, useParams } from 'react-router-dom'
import { api } from '../lib/api'
import { validateTeamContact } from '../lib/phone'
import type { TeamInviteInfo } from '../types'

/**
 * Public landing page for a team's share link. Only a name, a phone/email and a
 * role are needed — the person is added to the club right away.
 */
export function TeamJoinPage() {
  const { token = '' } = useParams()

  const [team, setTeam] = useState<TeamInviteInfo | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [name, setName] = useState('')
  const [contact, setContact] = useState('')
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

  const handleSubmit = async () => {
    const safeName = name.trim()
    const safeContact = contact.trim()
    if (!safeName || !safeContact) {
      setError('Enter your name and a phone number or email.')
      return
    }
    const contactCheck = validateTeamContact(safeContact)
    if (!contactCheck.ok) {
      setError(contactCheck.error ?? 'Enter a valid phone number or email address.')
      return
    }

    setError('')
    setIsSending(true)
    try {
      const response = await api.joinTeamAsMember(token, {
        name: safeName,
        contact: safeContact,
        role,
      })
      setMessage(
        `You joined ${response.teamName} as a ${role}. The team manager can now see you in the members list.`,
      )
      setName('')
      setContact('')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not join this team.')
    } finally {
      setIsSending(false)
    }
  }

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

              <Typography sx={{ fontSize: '0.86rem', color: 'text.secondary' }}>
                Fill in your name, phone or email and pick a role — you&apos;ll be added to the team straight
                away.
              </Typography>

              {message ? (
                <Alert severity="success" onClose={() => setMessage('')}>
                  {message}
                </Alert>
              ) : (
                <>
                  {error && (
                    <Alert severity="error" onClose={() => setError('')}>
                      {error}
                    </Alert>
                  )}
                  <TextField
                    label="Your name"
                    value={name}
                    onChange={(event) => setName(event.target.value)}
                    placeholder="Full name"
                    required
                  />
                  <TextField
                    label="Phone number or email"
                    value={contact}
                    onChange={(event) => setContact(event.target.value)}
                    placeholder="07XXXXXXXX or name@email.com"
                    helperText="The manager will use this to reach you."
                    required
                  />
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
                  <Button
                    variant="contained"
                    size="large"
                    onClick={() => void handleSubmit()}
                    disabled={isSending}
                    startIcon={<PersonAddAltRoundedIcon />}
                    sx={{ fontWeight: 800, alignSelf: 'flex-start' }}
                  >
                    {isSending ? 'Joining…' : `Join ${team.name}`}
                  </Button>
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
