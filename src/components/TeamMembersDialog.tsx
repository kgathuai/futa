import { useEffect, useState } from 'react'
import {
  Alert,
  Avatar,
  Box,
  Button,
  Chip,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Divider,
  MenuItem,
  Select,
  Stack,
  TextField,
  Typography,
} from '@mui/material'
import ContentCopyRoundedIcon from '@mui/icons-material/ContentCopyRounded'
import WhatsAppIcon from '@mui/icons-material/WhatsApp'
import { api } from '../lib/api'
import { copyToClipboard } from '../lib/share'
import type { TeamJoinRequest, TeamMember } from '../types'

interface TeamMembersDialogProps {
  open: boolean
  onClose: () => void
  teamName: string
}

const ROLE_OPTIONS = [
  { value: 'TM', label: 'TM' },
  { value: 'Coach', label: 'Coach' },
  { value: 'captain', label: 'Captain' },
  { value: 'player', label: 'Player' },
  { value: 'Fan', label: 'Fan' },
]

const defaultRoleForRequest = (request: TeamJoinRequest) =>
  request.requestedRole === 'fan' ? 'Fan' : 'player'

/**
 * Team manager tools: the club's share link, pending join requests and the
 * member list with editable roles.
 */
export function TeamMembersDialog({ open, onClose, teamName }: TeamMembersDialogProps) {
  const [inviteUrl, setInviteUrl] = useState('')
  const [requests, setRequests] = useState<TeamJoinRequest[]>([])
  const [members, setMembers] = useState<TeamMember[]>([])
  const [requestRoles, setRequestRoles] = useState<Record<string, string>>({})
  const [isLoading, setIsLoading] = useState(false)
  const [busyId, setBusyId] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  const load = async () => {
    const authToken = api.getToken()
    if (!authToken) {
      setError('Log in as a team manager to manage members.')
      return
    }

    setIsLoading(true)
    setError('')
    try {
      const [invite, requestResponse, memberResponse] = await Promise.all([
        api.ensureTeamInvite(authToken),
        api.getTeamJoinRequests(authToken),
        api.getTeamMembers(authToken),
      ])
      setInviteUrl(`${window.location.origin}${invite.path}`)
      setRequests(requestResponse.requests)
      setMembers(memberResponse.members)
      setRequestRoles(
        Object.fromEntries(requestResponse.requests.map((request) => [request.id, defaultRoleForRequest(request)])),
      )
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load the team members.')
    } finally {
      setIsLoading(false)
    }
  }

  useEffect(() => {
    if (open) {
      void load()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  const handleCopy = async () => {
    const copied = await copyToClipboard(inviteUrl)
    setNotice(copied ? 'Invite link copied.' : 'Could not copy — select the link and copy it manually.')
  }

  const handleWhatsApp = () => {
    const text = `Join ${teamName} on Kambumbu — players and fans welcome: ${inviteUrl}`
    window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank', 'noopener,noreferrer')
  }

  const respond = async (request: TeamJoinRequest, decision: 'approve' | 'decline') => {
    const authToken = api.getToken()
    if (!authToken) {
      return
    }

    const role = requestRoles[request.id] ?? defaultRoleForRequest(request)
    setBusyId(request.id)
    setError('')
    try {
      await api.respondToTeamJoinRequest(request.id, decision, role, authToken)
      setRequests((prev) => prev.filter((entry) => entry.id !== request.id))
      if (decision === 'approve') {
        setNotice(`${request.accountName} joined ${teamName} as ${role}.`)
        const memberResponse = await api.getTeamMembers(authToken)
        setMembers(memberResponse.members)
      } else {
        setNotice(`${request.accountName}'s request was declined.`)
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not answer that request.')
    } finally {
      setBusyId('')
    }
  }

  const changeRole = async (member: TeamMember, role: string) => {
    const authToken = api.getToken()
    if (!authToken) {
      return
    }

    setBusyId(member.id)
    setError('')
    try {
      const response = await api.updateTeamMemberRole(member.id, role, authToken)
      setMembers((prev) => prev.map((entry) => (entry.id === member.id ? response.member : entry)))
      setNotice(`${member.name} is now ${role}.`)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not change that role.')
    } finally {
      setBusyId('')
    }
  }

  return (
    <Dialog open={open} onClose={onClose} fullWidth maxWidth="sm">
      <DialogTitle sx={{ fontWeight: 800, pb: 1 }}>
        Members & invites
        <Typography sx={{ fontSize: '0.76rem', color: 'text.secondary', fontWeight: 500 }}>
          {teamName}
        </Typography>
      </DialogTitle>
      <DialogContent>
        <Stack spacing={1.6} sx={{ pt: 0.6 }}>
          {error && (
            <Alert severity="error" onClose={() => setError('')}>
              {error}
            </Alert>
          )}
          {notice && (
            <Alert severity="success" onClose={() => setNotice('')}>
              {notice}
            </Alert>
          )}

          <Box>
            <Typography sx={{ fontSize: '0.8rem', fontWeight: 800, mb: 0.6 }}>
              Invite players &amp; fans
            </Typography>
            <TextField
              size="small"
              value={inviteUrl}
              fullWidth
              slotProps={{ input: { readOnly: true } }}
              placeholder={isLoading ? 'Creating your invite link…' : 'Invite link'}
            />
            <Stack direction="row" spacing={1} sx={{ mt: 0.9, flexWrap: 'wrap', rowGap: 0.8 }}>
              <Button
                size="small"
                variant="outlined"
                startIcon={<ContentCopyRoundedIcon sx={{ fontSize: '0.9rem' }} />}
                onClick={() => void handleCopy()}
                disabled={!inviteUrl}
                sx={{ textTransform: 'none' }}
              >
                Copy link
              </Button>
              <Button
                size="small"
                variant="contained"
                startIcon={<WhatsAppIcon sx={{ fontSize: '0.95rem' }} />}
                onClick={handleWhatsApp}
                disabled={!inviteUrl}
                sx={{ textTransform: 'none', fontWeight: 800, bgcolor: '#25D366', color: '#07230f', '&:hover': { bgcolor: '#1fbe5a' } }}
              >
                Share on WhatsApp
              </Button>
            </Stack>
            <Typography sx={{ mt: 0.7, fontSize: '0.72rem', color: 'text.secondary' }}>
              Anyone with this link can ask to join as a player or a fan; you approve them and set the role.
            </Typography>
          </Box>

          <Divider />

          <Box>
            <Stack direction="row" sx={{ alignItems: 'center', justifyContent: 'space-between', mb: 0.7 }}>
              <Typography sx={{ fontSize: '0.8rem', fontWeight: 800 }}>
                Join requests
              </Typography>
              <Chip size="small" label={requests.length} sx={{ height: 20, fontSize: '0.66rem', fontWeight: 800 }} />
            </Stack>

            {requests.length === 0 ? (
              <Typography sx={{ fontSize: '0.78rem', color: 'text.secondary' }}>
                No pending requests. Share the link to start inviting people.
              </Typography>
            ) : (
              <Stack spacing={1}>
                {requests.map((request) => (
                  <Box
                    key={request.id}
                    sx={{ border: '1px solid rgba(137,151,178,0.22)', borderRadius: 1.4, p: 1.1 }}
                  >
                    <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
                      <Avatar sx={{ width: 30, height: 30, fontSize: '0.8rem', bgcolor: 'rgba(76,227,163,0.16)', color: 'primary.main' }}>
                        {request.accountName.charAt(0).toUpperCase()}
                      </Avatar>
                      <Box sx={{ minWidth: 0, flex: 1 }}>
                        <Typography sx={{ fontSize: '0.84rem', fontWeight: 700 }} noWrap>
                          {request.accountName}
                        </Typography>
                        <Typography sx={{ fontSize: '0.7rem', color: 'text.secondary' }} noWrap>
                          {request.accountEmail} · asked to join as {request.requestedRole}
                        </Typography>
                      </Box>
                      <Select
                        size="small"
                        value={requestRoles[request.id] ?? defaultRoleForRequest(request)}
                        onChange={(event) =>
                          setRequestRoles((prev) => ({ ...prev, [request.id]: event.target.value }))
                        }
                        sx={{ minWidth: 104, fontSize: '0.78rem' }}
                      >
                        {ROLE_OPTIONS.map((option) => (
                          <MenuItem key={option.value} value={option.value} sx={{ fontSize: '0.8rem' }}>
                            {option.label}
                          </MenuItem>
                        ))}
                      </Select>
                    </Stack>
                    <Stack direction="row" spacing={0.8} sx={{ mt: 0.9, justifyContent: 'flex-end' }}>
                      <Button
                        size="small"
                        variant="outlined"
                        onClick={() => void respond(request, 'decline')}
                        disabled={busyId === request.id}
                        sx={{ textTransform: 'none' }}
                      >
                        Decline
                      </Button>
                      <Button
                        size="small"
                        variant="contained"
                        onClick={() => void respond(request, 'approve')}
                        disabled={busyId === request.id}
                        sx={{ textTransform: 'none', fontWeight: 800 }}
                      >
                        Approve &amp; set role
                      </Button>
                    </Stack>
                  </Box>
                ))}
              </Stack>
            )}
          </Box>

          <Divider />

          <Box>
            <Typography sx={{ fontSize: '0.8rem', fontWeight: 800, mb: 0.7 }}>
              Team members ({members.length})
            </Typography>
            {members.length === 0 ? (
              <Typography sx={{ fontSize: '0.78rem', color: 'text.secondary' }}>
                No accounts are linked to this team yet.
              </Typography>
            ) : (
              <Stack spacing={0.9}>
                {members.map((member) => (
                  <Stack key={member.id} direction="row" spacing={1} sx={{ alignItems: 'center' }}>
                    <Avatar
                      src={member.avatar || undefined}
                      sx={{ width: 28, height: 28, fontSize: '0.76rem', bgcolor: 'rgba(159,176,201,0.16)', color: '#cfd8ec' }}
                    >
                      {member.name.charAt(0).toUpperCase()}
                    </Avatar>
                    <Box sx={{ minWidth: 0, flex: 1 }}>
                      <Typography sx={{ fontSize: '0.82rem', fontWeight: 700 }} noWrap>
                        {member.name}
                      </Typography>
                      <Typography sx={{ fontSize: '0.68rem', color: 'text.secondary' }} noWrap>
                        {member.email}
                      </Typography>
                    </Box>
                    <Select
                      size="small"
                      value={ROLE_OPTIONS.some((option) => option.value === member.role) ? member.role : 'player'}
                      onChange={(event) => void changeRole(member, event.target.value)}
                      disabled={busyId === member.id}
                      sx={{ minWidth: 104, fontSize: '0.78rem' }}
                    >
                      {ROLE_OPTIONS.map((option) => (
                        <MenuItem key={option.value} value={option.value} sx={{ fontSize: '0.8rem' }}>
                          {option.label}
                        </MenuItem>
                      ))}
                    </Select>
                  </Stack>
                ))}
              </Stack>
            )}
          </Box>
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} sx={{ textTransform: 'none' }}>
          Close
        </Button>
      </DialogActions>
    </Dialog>
  )
}
