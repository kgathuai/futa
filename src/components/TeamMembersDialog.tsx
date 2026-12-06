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
import type { TeamMember, TeamMemberInvite } from '../types'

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

/**
 * Team manager tools: the club's share link, invited members and the member
 * list with editable roles.
 */
export function TeamMembersDialog({ open, onClose, teamName }: TeamMembersDialogProps) {
  const [inviteUrl, setInviteUrl] = useState('')
  const [members, setMembers] = useState<TeamMember[]>([])
  const [invites, setInvites] = useState<TeamMemberInvite[]>([])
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
      const [invite, memberResponse, invitedResponse] = await Promise.all([
        api.ensureTeamInvite(authToken),
        api.getTeamMembers(authToken),
        api.getTeamInvitedMembers(authToken),
      ])
      setInviteUrl(`${window.location.origin}${invite.path}`)
      setMembers(memberResponse.members)
      setInvites(invitedResponse.invites)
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

  const removeInvite = async (invite: TeamMemberInvite) => {
    const authToken = api.getToken()
    if (!authToken) {
      return
    }

    setBusyId(invite.id)
    setError('')
    try {
      await api.removeTeamInvitedMember(invite.id, authToken)
      setInvites((prev) => prev.filter((entry) => entry.id !== invite.id))
      setNotice(`${invite.name} was removed from the invited members.`)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not remove that invited member.')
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
              Anyone with this link fills their name, phone/email and role — they are added to the club straight away.
            </Typography>
          </Box>

          <Divider />

          <Divider />

          <Box>
            <Stack direction="row" sx={{ alignItems: 'center', justifyContent: 'space-between', mb: 0.7 }}>
              <Typography sx={{ fontSize: '0.8rem', fontWeight: 800 }}>
                Invited members
              </Typography>
              <Chip size="small" label={invites.length} sx={{ height: 20, fontSize: '0.66rem', fontWeight: 800 }} />
            </Stack>
            {invites.length === 0 ? (
              <Typography sx={{ fontSize: '0.78rem', color: 'text.secondary' }}>
                Nobody has joined with the share link yet.
              </Typography>
            ) : (
              <Stack spacing={0.9}>
                {invites.map((invite) => (
                  <Stack key={invite.id} direction="row" spacing={1} sx={{ alignItems: 'center' }}>
                    <Avatar
                      sx={{ width: 28, height: 28, fontSize: '0.76rem', bgcolor: 'rgba(76,227,163,0.16)', color: 'primary.main' }}
                    >
                      {invite.name.charAt(0).toUpperCase()}
                    </Avatar>
                    <Box sx={{ minWidth: 0, flex: 1 }}>
                      <Typography sx={{ fontSize: '0.82rem', fontWeight: 700 }} noWrap>
                        {invite.name}
                      </Typography>
                      <Typography sx={{ fontSize: '0.68rem', color: 'text.secondary' }} noWrap>
                        {invite.contact}
                      </Typography>
                    </Box>
                    <Chip
                      size="small"
                      label={invite.role === 'fan' ? 'Fan' : 'Player'}
                      sx={{ height: 20, fontSize: '0.64rem', fontWeight: 800 }}
                    />
                    <Button
                      size="small"
                      color="error"
                      onClick={() => void removeInvite(invite)}
                      disabled={busyId === invite.id}
                      sx={{ textTransform: 'none' }}
                    >
                      Remove
                    </Button>
                  </Stack>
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
