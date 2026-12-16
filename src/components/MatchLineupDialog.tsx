import { useEffect, useMemo, useState } from 'react'
import {
  Alert,
  Box,
  Button,
  Chip,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Stack,
  TextField,
  Typography,
} from '@mui/material'
import { api } from '../lib/api'
import type { LineupPlayer, MatchAnnouncement, Player } from '../types'

interface MatchLineupDialogProps {
  open: boolean
  match: MatchAnnouncement | null
  team: string
  onClose: () => void
  onSaved: (match: MatchAnnouncement) => void
}

type LineupRole = 'starter' | 'substitute' | 'out'

const normalizeName = (value: string) => value.trim().toLowerCase()

const sameTeam = (a: string, b: string) => {
  const left = a.trim().toLowerCase()
  const right = b.trim().toLowerCase()
  return left === right || left.startsWith(`${right} `)
}

export function MatchLineupDialog({ open, match, team, onClose, onSaved }: MatchLineupDialogProps) {
  const [format, setFormat] = useState<7 | 11>(11)
  const [starters, setStarters] = useState<LineupPlayer[]>([])
  const [substitutes, setSubstitutes] = useState<LineupPlayer[]>([])
  const [squad, setSquad] = useState<Player[]>([])
  const [manualPlayers, setManualPlayers] = useState<LineupPlayer[]>([])
  const [manualName, setManualName] = useState('')
  const [loadingSquad, setLoadingSquad] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  const requiredStarters = format === 7 ? 7 : 11
  const kickoffPassed = Boolean(
    match && Number.isFinite(new Date(match.kickoff).getTime()) && new Date(match.kickoff).getTime() <= Date.now(),
  )

  useEffect(() => {
    if (!open || !match || !team) {
      return
    }
    const existing = (match.lineups ?? []).find((entry) => sameTeam(entry.team, team))
    setFormat(existing?.format === 7 ? 7 : 11)
    setStarters(existing?.starters ?? [])
    setSubstitutes(existing?.substitutes ?? [])
    setManualPlayers([])
    setManualName('')
    setError('')

    let active = true
    setLoadingSquad(true)
    api
      .getSquad(team)
      .then((response) => {
        if (active) {
          setSquad(response.squad ?? [])
        }
      })
      .catch(() => {
        if (active) {
          setSquad([])
        }
      })
      .finally(() => {
        if (active) {
          setLoadingSquad(false)
        }
      })

    return () => {
      active = false
    }
  }, [open, match, team])

  const candidates = useMemo(() => {
    const list: LineupPlayer[] = []
    const seen = new Set<string>()
    const add = (player: LineupPlayer) => {
      const key = normalizeName(player.name)
      if (!key || seen.has(key)) {
        return
      }
      seen.add(key)
      list.push(player)
    }
    squad.forEach((player) =>
      add({ id: player.id, name: player.name, number: player.number, position: player.position }),
    )
    starters.forEach(add)
    substitutes.forEach(add)
    manualPlayers.forEach(add)
    return list
  }, [squad, starters, substitutes, manualPlayers])

  const roleOf = (name: string): LineupRole => {
    const key = normalizeName(name)
    if (starters.some((player) => normalizeName(player.name) === key)) {
      return 'starter'
    }
    if (substitutes.some((player) => normalizeName(player.name) === key)) {
      return 'substitute'
    }
    return 'out'
  }

  const setRole = (player: LineupPlayer, role: LineupRole) => {
    const key = normalizeName(player.name)
    const without = (list: LineupPlayer[]) => list.filter((entry) => normalizeName(entry.name) !== key)
    setError('')
    if (role === 'starter') {
      setSubstitutes(without)
      setStarters((prev) =>
        prev.some((entry) => normalizeName(entry.name) === key) ? without(prev) : [...without(prev), player],
      )
      return
    }
    if (role === 'substitute') {
      setStarters(without)
      setSubstitutes((prev) =>
        prev.some((entry) => normalizeName(entry.name) === key) ? without(prev) : [...without(prev), player],
      )
      return
    }
    setStarters(without)
    setSubstitutes(without)
  }

  const changeFormat = (next: 7 | 11) => {
    setFormat(next)
    setError('')
    const required = next === 7 ? 7 : 11
    setStarters((prev) => (prev.length > required ? prev.slice(0, required) : prev))
  }

  const addManualPlayer = () => {
    const name = manualName.trim()
    if (!name) {
      return
    }
    const key = normalizeName(name)
    if (candidates.some((player) => normalizeName(player.name) === key)) {
      setManualName('')
      return
    }
    setManualPlayers((prev) => [...prev, { name }])
    setManualName('')
    setError('')
  }

  const handleSave = async () => {
    if (!match) {
      return
    }
    if (starters.length !== requiredStarters) {
      setError(`Choose exactly ${requiredStarters} starters for ${format}-a-side.`)
      return
    }
    const token = api.getToken()
    if (!token) {
      setError('Please log in to save the lineup.')
      return
    }
    setSaving(true)
    setError('')
    try {
      const updated = await api.saveMatchLineup(
        match.id,
        { team, format, starters, substitutes },
        token,
      )
      onSaved(updated)
      onClose()
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : 'Could not save the lineup.')
    } finally {
      setSaving(false)
    }
  }

  const renderRoleButton = (player: LineupPlayer, role: LineupRole, label: string) => {
    const active = roleOf(player.name) === role
    return (
      <Button
        key={role}
        size="small"
        variant={active ? 'contained' : 'outlined'}
        onClick={() => setRole(player, role)}
        disabled={kickoffPassed || saving}
        sx={{ minWidth: 0, px: 0.9, py: 0.2, fontSize: '0.68rem', textTransform: 'none' }}
      >
        {label}
      </Button>
    )
  }

  return (
    <Dialog open={open} onClose={onClose} maxWidth="sm" fullWidth>
      <DialogTitle sx={{ pb: 1 }}>
        <Typography sx={{ fontWeight: 800 }}>Match lineup</Typography>
        {match && (
          <Typography sx={{ color: 'text.secondary', fontSize: '0.82rem', mt: 0.4 }}>
            {match.homeTeam} vs {match.awayTeam} · {team}
          </Typography>
        )}
      </DialogTitle>
      <DialogContent sx={{ pt: 1 }}>
        {kickoffPassed && (
          <Alert severity="info" sx={{ mb: 1.5 }}>
            This match has kicked off, so the lineup is locked.
          </Alert>
        )}

        <Stack direction="row" spacing={1} sx={{ mb: 1.5, alignItems: 'center', flexWrap: 'wrap' }}>
          <Typography sx={{ fontSize: '0.78rem', fontWeight: 700, color: 'text.secondary' }}>
            Formation
          </Typography>
          <Button
            size="small"
            variant={format === 7 ? 'contained' : 'outlined'}
            onClick={() => changeFormat(7)}
            disabled={kickoffPassed}
            sx={{ textTransform: 'none', fontWeight: 700 }}
          >
            7-a-side
          </Button>
          <Button
            size="small"
            variant={format === 11 ? 'contained' : 'outlined'}
            onClick={() => changeFormat(11)}
            disabled={kickoffPassed}
            sx={{ textTransform: 'none', fontWeight: 700 }}
          >
            11-a-side
          </Button>
        </Stack>

        <Stack direction="row" spacing={1} sx={{ mb: 1.5, flexWrap: 'wrap' }}>
          <Chip
            size="small"
            label={`Starters ${starters.length}/${requiredStarters}`}
            color={starters.length === requiredStarters ? 'success' : 'default'}
          />
          <Chip size="small" label={`Subs ${substitutes.length}`} />
          <Chip size="small" label={`${candidates.length} players available`} variant="outlined" />
        </Stack>

        {error && (
          <Alert severity="error" sx={{ mb: 1.5 }}>
            {error}
          </Alert>
        )}

        {loadingSquad ? (
          <Typography color="text.secondary" sx={{ py: 2, fontSize: '0.85rem' }}>
            Loading squad...
          </Typography>
        ) : candidates.length === 0 ? (
          <Typography color="text.secondary" sx={{ py: 1, fontSize: '0.85rem' }}>
            Your squad is empty. Add players to the squad first, or type a name below.
          </Typography>
        ) : (
          <Stack spacing={0.8} sx={{ maxHeight: 320, overflowY: 'auto', pr: 0.5 }}>
            {candidates.map((player) => (
              <Stack
                key={`${normalizeName(player.name)}`}
                direction="row"
                spacing={1}
                sx={{
                  alignItems: 'center',
                  p: 1,
                  borderRadius: 1.5,
                  border: '1px solid rgba(137,151,178,0.18)',
                }}
              >
                <Box sx={{ flex: 1, minWidth: 0 }}>
                  <Typography sx={{ fontSize: '0.86rem', fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis' }}>
                    {player.name}
                    {player.number !== undefined ? ` · #${player.number}` : ''}
                  </Typography>
                  {player.position && (
                    <Typography sx={{ fontSize: '0.68rem', color: 'text.secondary' }}>
                      {player.position}
                    </Typography>
                  )}
                </Box>
                <Stack direction="row" spacing={0.4}>
                  {renderRoleButton(player, 'starter', 'Start')}
                  {renderRoleButton(player, 'substitute', 'Sub')}
                  {renderRoleButton(player, 'out', 'Out')}
                </Stack>
              </Stack>
            ))}
          </Stack>
        )}

        <Stack direction="row" spacing={1} sx={{ mt: 1.5 }}>
          <TextField
            size="small"
            fullWidth
            label="Add a player not in the squad"
            value={manualName}
            onChange={(event) => setManualName(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault()
                addManualPlayer()
              }
            }}
            disabled={kickoffPassed}
          />
          <Button
            variant="outlined"
            onClick={addManualPlayer}
            disabled={!manualName.trim() || kickoffPassed}
            sx={{ textTransform: 'none', fontWeight: 700, whiteSpace: 'nowrap' }}
          >
            Add
          </Button>
        </Stack>
      </DialogContent>
      <DialogActions sx={{ p: 2 }}>
        <Button onClick={onClose} sx={{ textTransform: 'none' }}>
          Cancel
        </Button>
        <Button
          variant="contained"
          onClick={() => void handleSave()}
          disabled={saving || kickoffPassed || starters.length !== requiredStarters}
          sx={{ textTransform: 'none', fontWeight: 800 }}
        >
          {saving ? 'Saving...' : 'Save lineup'}
        </Button>
      </DialogActions>
    </Dialog>
  )
}
