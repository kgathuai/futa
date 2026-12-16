import { useEffect, useMemo, useRef, useState } from 'react'
import type { ChangeEvent, FormEvent } from 'react'
import {
  Alert,
  AppBar,
  Box,
  Button,
  Card,
  CardContent,
  Chip,
  Container,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Drawer,
  Badge,
  FormControl,
  Menu,
  IconButton,
  InputLabel,
  MenuItem,
  Select,
  Stack,
  Divider,
  TextField,
  Toolbar,
  Typography,
} from '@mui/material'
import CloseRoundedIcon from '@mui/icons-material/CloseRounded'
import AccountCircleRoundedIcon from '@mui/icons-material/AccountCircleRounded'
import PhotoCameraRoundedIcon from '@mui/icons-material/PhotoCameraRounded'
import NotificationsNoneOutlinedIcon from '@mui/icons-material/NotificationsNoneOutlined'
import DashboardOutlinedIcon from '@mui/icons-material/DashboardOutlined'
import HomeOutlinedIcon from '@mui/icons-material/HomeOutlined'
import SportsSoccerOutlinedIcon from '@mui/icons-material/SportsSoccerOutlined'
import GroupsOutlinedIcon from '@mui/icons-material/GroupsOutlined'
import EmojiEventsOutlinedIcon from '@mui/icons-material/EmojiEventsOutlined'
import AdminPanelSettingsOutlinedIcon from '@mui/icons-material/AdminPanelSettingsOutlined'
import FacebookIcon from '@mui/icons-material/Facebook'
import InstagramIcon from '@mui/icons-material/Instagram'
import XIcon from '@mui/icons-material/X'
import WhatsAppIcon from '@mui/icons-material/WhatsApp'
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { api, subscribeToApiLoading } from '../lib/api'
import type { FriendlyRequest, MatchAnnouncement, NotificationItem } from '../types'
import { useAppData } from '../context/AppContext'
import { LoadingBar } from './LoadingBar'
import { TopToast } from './TopToast'
import { PasswordField } from './PasswordField'
import type { ToastMessage } from './TopToast'
import { SPORTS, isIndividualSport } from '../lib/sports'
import { isManagementRole } from '../lib/roles'
import { toDateTimeInputValue } from '../lib/matchFormat'
import { fileToAvatarDataUrl } from '../lib/avatar'
import { validateTeamContact } from '../lib/phone'
import { useI18n } from '../lib/i18n'
import { useColorMode } from '../theme/ColorModeProvider'
import type { TranslationKey } from '../lib/i18n'
import { computeTeamStats } from '../lib/teamStats'
import { hasRecordedScore } from '../lib/matchStatus'

// Social profiles shown in the footer — replace with the club's own handles.
const socialLinks = [
  // Support line: 0114 242 009 (Kenya) → international format for wa.me.
  { label: 'WhatsApp', href: 'https://wa.me/254114242009?text=Hi%20Kambumbu%20support', icon: 'whatsapp' as const },
  { label: 'Facebook', href: 'https://facebook.com/kambumbuke', icon: 'facebook' as const },
  { label: 'TikTok', href: 'https://tiktok.com/@kambumbuke', icon: 'tiktok' as const },
  { label: 'X', href: 'https://x.com/kambumbuke', icon: 'x' as const },
  { label: 'Instagram', href: 'https://instagram.com/kambumbuke', icon: 'instagram' as const },
]

const TikTokIcon = ({ fontSize = '1.15rem' }: { fontSize?: string }) => (
  <Box component="svg" viewBox="0 0 24 24" sx={{ width: fontSize, height: fontSize, fill: 'currentColor' }}>
    <path d="M16.6 5.82a5.3 5.3 0 0 1-1.2-3.32h-3.1v11.2a2.6 2.6 0 1 1-1.86-2.5V8.05a5.7 5.7 0 1 0 4.96 5.65V8.9a8.4 8.4 0 0 0 4.4 1.26V7.06a5.3 5.3 0 0 1-3.2-1.24Z" />
  </Box>
)

const sports = ['Football', 'Handball', 'Volleyball', 'Basketball', 'Rugby', 'Tennis', 'Paddle Tennis', 'Table Tennis', 'Pool Table']

const links: Array<{ to: string; key: TranslationKey }> = [
  { to: '/', key: 'home' },
  { to: '/friendlies', key: 'friendlies' },
  { to: '/team', key: 'teams' },
  { to: '/tournaments', key: 'tournaments' },
]

interface AuthOutletContext {
  loggedInUser: string | null
  loggedInRole: string | null
  loggedInAccountId: string | null
  loggedInTeam: string | null
  loggedInSports?: string[]
}

const ROLE_LABELS: Record<string, string> = {
  tm: 'Team Manager',
  coach: 'Coach',
  captain: 'Captain',
  player: 'Player',
  referee: 'Referee',
  fan: 'Fan',
  admin: 'Admin',
  superadmin: 'Superadmin',
}

const formatKickoffLabel = (value: string) => {
  const date = new Date(value)
  if (!Number.isFinite(date.getTime())) {
    return 'Kickoff TBC'
  }
  return date.toLocaleString([], {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  })
}

const formatBookingWhen = (date: string, time: string) => {
  const parsed = new Date(`${date}T${time || '00:00'}`)
  if (!Number.isFinite(parsed.getTime())) {
    return `${date} ${time}`.trim()
  }
  return parsed.toLocaleString([], {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  })
}

const roleLabel = (role: string | null | undefined) => {
  const key = (role ?? '').trim().toLowerCase()
  if (!key) {
    return 'Player'
  }
  return ROLE_LABELS[key] ?? key.toUpperCase()
}

export function Layout() {
  const location = useLocation()
  const navigate = useNavigate()
  const scrollToTop = () => window.scrollTo({ top: 0, behavior: 'smooth' })
  const { refreshTeam, matches, team, friendlies, updateMatch } = useAppData()
  const currentYear = new Date().getFullYear()
  const { language, setLanguage, t } = useI18n()
  const { mode, toggleMode } = useColorMode()
  const [isAuthOpen, setIsAuthOpen] = useState(false)
  const [authView, setAuthView] = useState<'login' | 'register' | 'forgot'>('login')
  const [authMessage, setAuthMessage] = useState('')
  const [toast, setToast] = useState<ToastMessage | null>(null)
  const [friendInviteLink, setFriendInviteLink] = useState<string | null>(null)
  const [friendInviteCopied, setFriendInviteCopied] = useState(false)
  const [forgotEmail, setForgotEmail] = useState('')
  const [isSendingReset, setIsSendingReset] = useState(false)
  const [emailVerified, setEmailVerified] = useState(true)
  const [emailVerificationEnabled, setEmailVerificationEnabled] = useState(true)
  const [showVerifyBanner, setShowVerifyBanner] = useState(true)
  const [registerNotice, setRegisterNotice] = useState<{ email: string; sent: boolean } | null>(null)
  const [isResendingVerification, setIsResendingVerification] = useState(false)
  const refereeNoticeShown = useRef(false)
  const [hideTopChrome, setHideTopChrome] = useState(false)
  const isHomePage = location.pathname === '/'

  // Auto-hide the top banner when the page or the fixed-height home feed
  // scrolls down; reveal it at the top or when scrolling back up.
  useEffect(() => {
    let frame = 0
    let lastY = window.scrollY
    const update = (y: number) => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        if (y <= 12) {
          setHideTopChrome(false)
        } else if (y > lastY + 4) {
          setHideTopChrome(true)
        } else if (y < lastY - 4) {
          setHideTopChrome(false)
        }
        lastY = y
      })
    }
    const onScroll = () => update(window.scrollY)
    const onInnerScroll = (event: Event) => {
      const detail = (event as CustomEvent<{ y?: number }>).detail
      update(Number(detail?.y ?? 0))
    }
    window.addEventListener('scroll', onScroll, { passive: true })
    window.addEventListener('kambumbu:inner-scroll', onInnerScroll as EventListener)
    return () => {
      cancelAnimationFrame(frame)
      window.removeEventListener('scroll', onScroll)
      window.removeEventListener('kambumbu:inner-scroll', onInnerScroll as EventListener)
    }
  }, [])

  useEffect(() => {
    setHideTopChrome(false)
  }, [location.pathname])

  // Join links can open the auth drawer straight on the register form; team
  // registration can also preselect the team-manager role.
  useEffect(() => {
    const openAuth = (event: Event) => {
      const detail = (event as CustomEvent<{ view?: 'login' | 'register'; role?: string }>).detail
      setAuthView(detail?.view === 'register' ? 'register' : 'login')
      if (detail?.view === 'register' && detail.role) {
        setRegisterRole(detail.role)
      }
      setIsAuthOpen(true)
    }
    window.addEventListener('kambumbu:open-auth', openAuth)
    return () => window.removeEventListener('kambumbu:open-auth', openAuth)
  }, [])

  // Auth messages surface at the top of the screen and clear themselves.
  useEffect(() => {
    if (!authMessage) {
      return
    }
    setToast({ message: authMessage, severity: 'info' })
    const timer = window.setTimeout(() => setAuthMessage(''), 5000)
    return () => window.clearTimeout(timer)
  }, [authMessage])
  const [isNotificationsOpen, setIsNotificationsOpen] = useState(false)

  const [loginEmail, setLoginEmail] = useState('')
  const [loginPassword, setLoginPassword] = useState('')

  const [registerName, setRegisterName] = useState('')
  const [registerContact, setRegisterContact] = useState('')
  const [registerRole, setRegisterRole] = useState('')
  const [registerSport, setRegisterSport] = useState('')
  const [registerPassword, setRegisterPassword] = useState('')
  const [registerConfirm, setRegisterConfirm] = useState('')

  const [loggedInUser, setLoggedInUser] = useState<string | null>(null)
  const [loggedInRole, setLoggedInRole] = useState<string | null>(null)
  const [loggedInAccountId, setLoggedInAccountId] = useState<string | null>(null)
  const [loggedInTeam, setLoggedInTeam] = useState<string | null>(null)
  const [loggedInEmail, setLoggedInEmail] = useState('')
  const [loggedInPhone, setLoggedInPhone] = useState('')
  const [loggedInSport, setLoggedInSport] = useState('')
  const [profileCounty, setProfileCounty] = useState('')
  const [profileHomeGround, setProfileHomeGround] = useState('')
  const [profileAvatar, setProfileAvatar] = useState('')
  const [profileSports, setProfileSports] = useState<string[]>([])
  const [isSavingSports, setIsSavingSports] = useState(false)
  const [sportsMenuAnchor, setSportsMenuAnchor] = useState<HTMLElement | null>(null)
  const [activeSport, setActiveSport] = useState<string>('')
  const [sportStats, setSportStats] = useState<{ played: number; wins: number; draws: number; losses: number; next: { opponent: string; when: string; venue: string } | null } | null>(null)
  const [isSavingAvatar, setIsSavingAvatar] = useState(false)
  const avatarInputRef = useRef<HTMLInputElement | null>(null)
  const [avatarMenuAnchor, setAvatarMenuAnchor] = useState<HTMLElement | null>(null)
  const [notifications, setNotifications] = useState<NotificationItem[]>([])
  const [friendlyResponses, setFriendlyResponses] = useState<Record<string, 'accepted' | 'declined'>>({})
  const [matchInviteResponses, setMatchInviteResponses] = useState<Record<string, 'accepted' | 'declined'>>({})
  const [rescheduleInviteId, setRescheduleInviteId] = useState<string | null>(null)
  const [rescheduleInviteKickoff, setRescheduleInviteKickoff] = useState('')
  const [rescheduleInviteError, setRescheduleInviteError] = useState('')
  const [isReschedulingInvite, setIsReschedulingInvite] = useState(false)
  const [isApiLoading, setIsApiLoading] = useState(false)

  const myTeamName = (loggedInTeam ?? '').trim()
  const myTeamProfile =
    myTeamName && team.name.trim().toLowerCase() === myTeamName.toLowerCase() ? team : null
  useEffect(() => {
    if (profileSports.length === 0) {
      setActiveSport('')
      return
    }
    if (!profileSports.includes(activeSport)) {
      setActiveSport(profileSports[0])
    }
  }, [profileSports, activeSport])

  useEffect(() => {
    const token = api.getToken()
    if (!activeSport || !isIndividualSport(activeSport) || !token) {
      setSportStats(null)
      return
    }
    let active = true
    void api
      .getSportStats(activeSport, token)
      .then((stats) => {
        if (active) {
          setSportStats(stats)
        }
      })
      .catch(() => undefined)
    return () => {
      active = false
    }
  }, [activeSport, isAuthOpen])

  const sportMatches = useMemo(
    () => (activeSport ? matches.filter((match) => match.sport === activeSport) : matches),
    [matches, activeSport],
  )
  const myTeamStats = useMemo(() => computeTeamStats(sportMatches, myTeamName), [sportMatches, myTeamName])
  const myTeamCounty = myTeamProfile?.county || profileCounty
  const myTeamGround = myTeamProfile?.homeGround || profileHomeGround
  const myRoleLabel = roleLabel(loggedInRole)
  const isRefereeAccount = (loggedInRole ?? '').trim().toLowerCase() === 'referee'
  const [refereeBookings, setRefereeBookings] = useState<FriendlyRequest[]>([])
  const [openRefereeGames, setOpenRefereeGames] = useState<{
    friendlies: FriendlyRequest[]
    matches: MatchAnnouncement[]
  }>({ friendlies: [], matches: [] })
  const [claimingId, setClaimingId] = useState('')
  const [followedTeams, setFollowedTeams] = useState<string[]>([])
  const [refereeActionId, setRefereeActionId] = useState('')
  const [reportBooking, setReportBooking] = useState<FriendlyRequest | null>(null)
  const [reportHomeScore, setReportHomeScore] = useState('')
  const [reportAwayScore, setReportAwayScore] = useState('')
  const [reportNotes, setReportNotes] = useState('')
  const [isSubmittingReport, setIsSubmittingReport] = useState(false)

  // Referees get a one-off reminder that they are not tied to a team.
  useEffect(() => {
    if (!isAuthOpen) {
      refereeNoticeShown.current = false
      return
    }
    if (!isRefereeAccount || refereeNoticeShown.current) {
      return
    }
    refereeNoticeShown.current = true
    setToast({
      message: 'Referee accounts are not attached to a team. Your bookings appear above.',
      severity: 'info',
    })
  }, [isAuthOpen, isRefereeAccount])

  const upcomingMatches = useMemo(() => {
    const now = Date.now()
    const normalisedTeam = myTeamName.toLowerCase()
    return sportMatches
      .filter((match) => {
        const involvesMe =
          !normalisedTeam ||
          match.homeTeam.trim().toLowerCase() === normalisedTeam ||
          match.awayTeam.trim().toLowerCase() === normalisedTeam
        if (!involvesMe || hasRecordedScore(match.homeScore, match.awayScore)) {
          return false
        }
        const kickoff = new Date(match.kickoff).getTime()
        if (!Number.isFinite(kickoff)) {
          return false
        }
        return kickoff + (match.durationMinutes ?? 90) * 60_000 > now
      })
      .sort((a, b) => new Date(a.kickoff).getTime() - new Date(b.kickoff).getTime())
      .slice(0, 5)
  }, [sportMatches, myTeamName])


  useEffect(() => subscribeToApiLoading(setIsApiLoading), [])

  // A 401 from any authenticated request means the session token expired or was revoked.
  useEffect(() => {
    const handleUnauthorized = () => {
      api.clearToken()
      setLoggedInUser(null)
      setLoggedInRole(null)
      setLoggedInAccountId(null)
      setLoggedInTeam(null)
      setLoggedInEmail('')
      setLoggedInSport('')
      setNotifications([])
      setProfileCounty('')
      setProfileHomeGround('')
      setProfileAvatar('')
      setEmailVerified(true)
      setAuthView('login')
      setIsAuthOpen(true)
      setAuthMessage('Your session has expired. Please log in again.')
    }

    window.addEventListener('futa:unauthorized', handleUnauthorized)
    return () => {
      window.removeEventListener('futa:unauthorized', handleUnauthorized)
    }
  }, [])

  const loadNotifications = async (accountId: string | null) => {
    const token = api.getToken()
    if (!token || !accountId) {
      setNotifications([])
      return
    }

    try {
      const response = await api.getNotifications(token)
      setNotifications(response)
    } catch {
      setNotifications([])
    }
  }

  useEffect(() => {
    let active = true
    void api
      .getPublicConfig()
      .then((config) => {
        if (active) {
          setEmailVerificationEnabled(config.emailVerification)
        }
      })
      .catch(() => undefined)
    return () => {
      active = false
    }
  }, [])

  useEffect(() => {
    const restoreSession = async () => {
      const token = api.getToken()
      if (!token) {
        return
      }

      try {
        const response = await api.me(token)
        setLoggedInUser(response.user.name || response.user.email)
        setLoggedInRole(response.user.role)
        setLoggedInAccountId(response.user.id)
        setLoggedInTeam(response.user.team)
        setLoggedInEmail(response.user.email ?? '')
        setLoggedInPhone(response.user.phone ?? '')
        setLoggedInSport(response.user.sport ?? '')
                setProfileCounty(response.user.county ?? '')
        setProfileHomeGround(response.user.homeGround ?? '')
        setProfileAvatar(response.user.avatar ?? '')
      setProfileSports(response.user.sports ?? [])
        setProfileSports(response.user.sports ?? [])
        setEmailVerified(response.user.emailVerified !== false)
        void refreshTeam()
      } catch {
        api.clearToken()
      }
    }

    void restoreSession()
  }, [refreshTeam])

  const handleLogin = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const userEmail = loginEmail.trim().toLowerCase()
    const userPassword = loginPassword.trim()
    if (!userEmail || !userPassword) {
      setAuthMessage('Enter your email and password to log in.')
      return
    }

    try {
      const response = await api.login({ email: userEmail, password: userPassword })
      api.setToken(response.token)
      setLoggedInUser(response.user.name || response.user.email)
      setLoggedInRole(response.user.role)
      setLoggedInAccountId(response.user.id)
      setLoggedInTeam(response.user.team)
      setLoggedInEmail(response.user.email ?? '')
      setLoggedInPhone(response.user.phone ?? '')
      setLoggedInSport(response.user.sport ?? '')
            setProfileCounty(response.user.county ?? '')
      setProfileHomeGround(response.user.homeGround ?? '')
      setProfileAvatar(response.user.avatar ?? '')
      setProfileSports(response.user.sports ?? [])
      setEmailVerified(response.user.emailVerified !== false)
      void refreshTeam()
      setAuthMessage(`Signed in as ${response.user.name || response.user.email} (${response.user.role}).`)
      setLoginEmail('')
      setLoginPassword('')
      setIsAuthOpen(false)
    } catch (error) {
      setAuthMessage(error instanceof Error ? error.message : 'Login failed.')
    }
  }

  const handleRegister = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const safeName = registerName.trim()
    const safeContact = registerContact.trim()
    const email = safeContact.includes('@') ? safeContact.toLowerCase() : ''
    const safeRole = registerRole.trim()
    const safeSport = registerSport.trim()
    const safePassword = registerPassword.trim()
    const safeConfirm = registerConfirm.trim()

    if (!safeName || !safeContact || !safeRole || !safeSport || !safePassword) {
      setAuthMessage('Fill in your name, phone or email, role, sport and password.')
      return
    }

    const contactCheck = validateTeamContact(safeContact)
    if (!contactCheck.ok) {
      setAuthMessage(contactCheck.error ?? 'Enter a valid phone number or email address.')
      return
    }

    if (safePassword.length < 6) {
      setAuthMessage('Choose a password with at least 6 characters.')
      return
    }
    if (safePassword !== safeConfirm) {
      setAuthMessage('The two passwords do not match.')
      return
    }

    try {
      const response = await api.register({
        name: safeName,
        contact: safeContact,
        role: safeRole,
        sport: safeSport,
        password: safePassword,
      })

      // Sign the new account in right away when verification is paused, then
      // take them to the home page. With verification on, they log in first.
      if (response.emailVerification === false) {
        const user = response.user
        api.setToken(response.token)
        setLoggedInUser(user.name || user.email || user.phone || 'Player')
        setLoggedInRole(user.role)
        setLoggedInAccountId(user.id)
        setLoggedInTeam(user.team)
        setLoggedInEmail(user.email ?? '')
        setLoggedInPhone(user.phone ?? '')
        setLoggedInSport(user.sport ?? '')
        setProfileCounty(user.county ?? '')
        setProfileHomeGround(user.homeGround ?? '')
        setProfileAvatar(user.avatar ?? '')
        setProfileSports(user.sports ?? [])
        setEmailVerified(user.emailVerified !== false)
        void refreshTeam()
        setIsAuthOpen(false)
        setRegisterNotice(null)
        setToast({
          message: response.joinedTeam
            ? `Welcome! You're now on ${response.joinedTeam}.`
            : 'Account created. Welcome to Kambumbu!',
          severity: 'success',
        })
        navigate('/')
        window.scrollTo({ top: 0, behavior: 'smooth' })
      } else {
        setAuthView('login')
        setLoginEmail(safeContact)
        setLoginPassword('')
        setRegisterNotice({ email: email ? safeContact : '', sent: response.verificationEmailSent !== false })
        setAuthMessage(
          response.verificationEmailSent === false
            ? 'Account created, but we could not send the verification email. Tap “Resend verification” below.'
            : 'Account created. Check your inbox to verify, then log in.',
        )
      }
      setRegisterName('')
      setRegisterContact('')
      setRegisterRole('')
      setRegisterSport('')
      setRegisterPassword('')
      setRegisterConfirm('')
    } catch (error) {
      setAuthMessage(error instanceof Error ? error.message : 'Registration failed.')
    }
  }

  const handleForgotPassword = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const email = forgotEmail.trim().toLowerCase()
    if (!email) {
      setAuthMessage('Enter the email address on your account.')
      return
    }

    setIsSendingReset(true)
    try {
      const response = await api.forgotPassword(email)
      setAuthMessage(
        response.deliveryConfigured
          ? response.message
          : `${response.message} (This server has no email provider configured yet.)`,
      )
      setAuthView('login')
    } catch (error) {
      setAuthMessage(error instanceof Error ? error.message : 'Could not start the reset.')
    } finally {
      setIsSendingReset(false)
    }
  }

  const handleResendVerification = async () => {
    const token = api.getToken()
    if (!token) {
      return
    }

    setIsResendingVerification(true)
    try {
      const response = await api.resendVerification(token)
      setToast({ message: response.message, severity: 'info' })
    } catch (error) {
      setToast({
        message: error instanceof Error ? error.message : 'Could not resend the verification email.',
        severity: 'error',
      })
    } finally {
      setIsResendingVerification(false)
    }
  }

  const loadOpenRefereeGames = async () => {
    const token = api.getToken()
    if (!token) {
      return
    }
    try {
      const response = await api.getOpenRefereeGames(token)
      setOpenRefereeGames({ friendlies: response.friendlies, matches: response.matches })
    } catch {
      setOpenRefereeGames({ friendlies: [], matches: [] })
    }
  }

  const handleClaimGame = async (kind: 'friendly' | 'match', id: string) => {
    const token = api.getToken()
    if (!token) {
      return
    }

    setClaimingId(id)
    try {
      await api.claimRefereeGame(kind, id, token)
      setToast({ message: 'Game claimed — the teams have been notified.', severity: 'success' })
      await loadOpenRefereeGames()
      const bookings = await api.getRefereeBookings(token)
      setRefereeBookings(bookings)
    } catch (error) {
      setToast({
        message: error instanceof Error ? error.message : 'Could not claim that game.',
        severity: 'error',
      })
    } finally {
      setClaimingId('')
    }
  }

  const handleRefereeRespond = async (bookingId: string, status: 'accepted' | 'declined') => {
    const token = api.getToken()
    if (!token) {
      return
    }

    setRefereeActionId(bookingId)
    try {
      const response = await api.respondToRefereeBooking(bookingId, status, token)
      setRefereeBookings((prev) =>
        prev.map((booking) => (booking.id === bookingId ? response.booking : booking)),
      )
      setToast({
        message: status === 'accepted' ? 'Booking confirmed.' : 'Booking declined.',
        severity: status === 'accepted' ? 'success' : 'info',
      })
    } catch (error) {
      setToast({
        message: error instanceof Error ? error.message : 'Could not update that booking.',
        severity: 'error',
      })
    } finally {
      setRefereeActionId('')
    }
  }

  const handleSubmitRefereeReport = async () => {
    if (!reportBooking) {
      return
    }

    const token = api.getToken()
    if (!token) {
      return
    }

    const homeScore = Number(reportHomeScore)
    const awayScore = Number(reportAwayScore)
    if (!Number.isFinite(homeScore) || !Number.isFinite(awayScore) || reportHomeScore === '' || reportAwayScore === '') {
      setToast({ message: 'Enter both scores.', severity: 'error' })
      return
    }

    setIsSubmittingReport(true)
    try {
      const response = await api.submitRefereeReport(
        reportBooking.id,
        { homeScore, awayScore, notes: reportNotes },
        token,
      )
      setRefereeBookings((prev) =>
        prev.map((booking) => (booking.id === reportBooking.id ? response.booking : booking)),
      )
      setToast({ message: 'Match report submitted.', severity: 'success' })
      setReportBooking(null)
      setReportHomeScore('')
      setReportAwayScore('')
      setReportNotes('')
    } catch (error) {
      setToast({
        message: error instanceof Error ? error.message : 'Could not submit that report.',
        severity: 'error',
      })
    } finally {
      setIsSubmittingReport(false)
    }
  }

  const handleLogout = async () => {
    const token = api.getToken()
    if (token) {
      try {
        await api.logout(token)
      } catch {
        // Ignore logout request failures and clear local session anyway.
      }
    }

    api.clearToken()
    setLoggedInUser(null)
    setLoggedInRole(null)
    setLoggedInAccountId(null)
    setLoggedInTeam(null)
    setLoggedInEmail('')
    setLoggedInSport('')
    setNotifications([])
    setProfileCounty('')
    setProfileHomeGround('')
    setProfileAvatar('')
    setEmailVerified(true)
    void refreshTeam()
    setAuthMessage('You have logged out.')
  }

  const handleAvatarChange = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) {
      return
    }

    const token = api.getToken()
    if (!token) {
      setToast({ message: 'Please log in again.', severity: 'error' })
      return
    }

    if (!file.type.startsWith('image/')) {
      setToast({ message: 'Choose an image file (JPG, PNG or WebP).', severity: 'error' })
      return
    }

    if (file.size > 8 * 1024 * 1024) {
      setToast({ message: 'That image is too large. Pick one under 8 MB.', severity: 'error' })
      return
    }

    setIsSavingAvatar(true)
    try {
      const dataUrl = await fileToAvatarDataUrl(file)
      const response = await api.updateProfile({ avatar: dataUrl }, token)
      setProfileAvatar(response.user.avatar ?? '')
      setProfileSports(response.user.sports ?? [])
      setToast({ message: 'Profile picture updated.', severity: 'success' })
    } catch (error) {
      setToast({ message: error instanceof Error ? error.message : 'Could not update your picture.', severity: 'error' })
    } finally {
      setIsSavingAvatar(false)
    }
  }

  const handleSaveSports = async (sports: string[]) => {
    const token = api.getToken()
    if (!token) {
      return
    }
    setIsSavingSports(true)
    try {
      const response = await api.updateProfile({ sports }, token)
      setProfileSports(response.user.sports ?? sports)
      setToast({ message: 'Sports updated.', severity: 'success' })
    } catch (error) {
      setToast({
        message: error instanceof Error ? error.message : 'Could not update your sports.',
        severity: 'error',
      })
    } finally {
      setIsSavingSports(false)
    }
  }

  const handleRemoveAvatar = async () => {
    const token = api.getToken()
    if (!token) {
      setToast({ message: 'Please log in again.', severity: 'error' })
      return
    }

    setIsSavingAvatar(true)
    try {
      const response = await api.updateProfile({ avatar: '' }, token)
      setProfileAvatar(response.user.avatar ?? '')
      setProfileSports(response.user.sports ?? [])
      setToast({ message: 'Profile picture removed.', severity: 'success' })
    } catch (error) {
      setToast({ message: error instanceof Error ? error.message : 'Could not remove your picture.', severity: 'error' })
    } finally {
      setIsSavingAvatar(false)
    }
  }

  useEffect(() => {
    if (!loggedInAccountId) {
      setFollowedTeams([])
      return
    }

    const token = api.getToken()
    if (!token) {
      return
    }

    let active = true
    void api
      .getFollowedTeams(token)
      .then((response) => {
        if (active) {
          setFollowedTeams(response.teams)
        }
      })
      .catch(() => undefined)

    return () => {
      active = false
    }
  }, [loggedInAccountId, isAuthOpen])

  const handleUnfollow = async (teamName: string) => {
    const token = api.getToken()
    if (!token) {
      return
    }
    try {
      await api.unfollowTeam(teamName, token)
      setFollowedTeams((prev) => prev.filter((name) => name.toLowerCase() !== teamName.toLowerCase()))
    } catch {
      // Keep the entry if the request failed.
    }
  }

  useEffect(() => {
    if (isAuthOpen && isRefereeAccount) {
      void loadOpenRefereeGames()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isAuthOpen, isRefereeAccount])

  // Referees are not attached to a team — load the friendly fixtures they officiate.
  useEffect(() => {
    if (!isRefereeAccount || !loggedInAccountId) {
      setRefereeBookings([])
      return
    }

    const token = api.getToken()
    if (!token) {
      return
    }

    let active = true
    void api
      .getRefereeBookings(token)
      .then((bookings) => {
        if (active) {
          setRefereeBookings(bookings)
        }
      })
      .catch(() => {
        if (active) {
          setRefereeBookings([])
        }
      })

    return () => {
      active = false
    }
  }, [isRefereeAccount, loggedInAccountId])

  // Re-fetch on sign-in and whenever a drawer opens so new replies show up.
  useEffect(() => {
    void loadNotifications(loggedInAccountId)
  }, [loggedInAccountId, isAuthOpen, isNotificationsOpen])

  const unreadNotificationCount = notifications.filter((notification) => !notification.read).length
  const normalizedRole = loggedInRole?.trim().toLowerCase() ?? ''
  const canAccessDashboard =
    Boolean(loggedInUser) &&
    (normalizedRole === 'coach' ||
      normalizedRole === 'tm' ||
      normalizedRole === 'captain' ||
      normalizedRole === 'admin' ||
      normalizedRole === 'superadmin')
  const canAccessAdmin = Boolean(loggedInUser) && normalizedRole === 'superadmin'

  const navLinks = [
    ...(canAccessDashboard ? [{ to: '/team-dashboard', key: 'dashboard' as TranslationKey }] : []),
    ...(canAccessAdmin ? [{ to: '/admin', key: 'admin' as TranslationKey }] : []),
    ...links,
  ]

  const openInviteReschedule = (matchId: string, kickoff: string) => {
    setRescheduleInviteId(matchId)
    setRescheduleInviteKickoff(toDateTimeInputValue(kickoff))
    setRescheduleInviteError('')
  }

  const handleRescheduleInvite = async () => {
    if (!rescheduleInviteId) {
      return
    }
    const token = api.getToken()
    if (!token) {
      setRescheduleInviteError('Please log in again.')
      return
    }
    if (!rescheduleInviteKickoff || new Date(rescheduleInviteKickoff).getTime() <= Date.now()) {
      setRescheduleInviteError('Pick a future date and time.')
      return
    }

    setIsReschedulingInvite(true)
    setRescheduleInviteError('')
    try {
      const updated = await api.updateMatchDetails(
        rescheduleInviteId,
        { kickoff: new Date(rescheduleInviteKickoff).toISOString() },
        token,
      )
      updateMatch(updated)
      setRescheduleInviteId(null)
      setToast({
        message: 'New date sent — confirm the fixture once the time works for you.',
        severity: 'success',
      })
    } catch (error) {
      setRescheduleInviteError(
        error instanceof Error ? error.message : 'Could not reschedule that fixture.',
      )
    } finally {
      setIsReschedulingInvite(false)
    }
  }

  const respondToMatchInvite = async (matchId: string, decision: 'accept' | 'decline') => {
    const token = api.getToken()
    if (!token) {
      setToast({ message: 'Please log in again.', severity: 'error' })
      return
    }

    try {
      await api.respondToMatchInvite(matchId, decision, token)
      setMatchInviteResponses((prev) => ({
        ...prev,
        [matchId]: decision === 'accept' ? 'accepted' : 'declined',
      }))
      setToast({
        message: decision === 'accept' ? 'Fixture accepted — it is now scheduled.' : 'Fixture declined.',
        severity: decision === 'accept' ? 'success' : 'info',
      })
    } catch (error) {
      setToast({
        message: error instanceof Error ? error.message : 'Could not answer the invitation.',
        severity: 'error',
      })
    }
  }

  const respondToFriendlyRequest = async (
    notification: NotificationItem,
    action: 'accept' | 'decline',
  ) => {
    const token = api.getToken()
    const requestId = notification.relatedFriendlyRequestId
    if (!token || !requestId) {
      return
    }

    try {
      if (action === 'accept') {
        await api.acceptFriendlyRequest(requestId, token)
      } else {
        await api.declineFriendlyRequest(requestId, token)
      }
      setNotifications((prev) =>
        prev.map((item) => (item.id === notification.id ? { ...item, read: true } : item)),
      )
      setFriendlyResponses((prev) => ({
        ...prev,
        [requestId]: action === 'accept' ? 'accepted' : 'declined',
      }))
      setToast({
        message: action === 'accept' ? 'Friendly confirmed.' : 'Friendly declined.',
        severity: action === 'accept' ? 'success' : 'info',
      })
    } catch (error) {
      setToast({
        message: error instanceof Error ? error.message : 'Could not respond to that request.',
        severity: 'error',
      })
    }
  }

  const handleNotificationRead = async (notificationId: string, alreadyRead: boolean) => {
    const notification = notifications.find((item) => item.id === notificationId)
    if (notification) {
      // Jump straight to the action the notification is about.
      setIsNotificationsOpen(false)
      setIsAuthOpen(false)
      navigate(
        notification.relatedTournamentId
          ? `/tournaments?tournament=${notification.relatedTournamentId}`
          : notification.type === 'friendly-request'
          ? '/friendlies'
          : notification.type === 'team-join-request' || notification.type === 'team-join-decision'
          ? '/team-dashboard?members=1'
          : notification.type === 'match-score-reminder' ||
              notification.type === 'friendly-accepted' ||
              notification.type === 'referee-booking'
            ? '/team-dashboard?create=manage'
            : '/',
      )
    }

    if (alreadyRead) {
      return
    }

    const token = api.getToken()
    if (!token) {
      return
    }

    try {
      await api.markNotificationRead(notificationId, token)
      setNotifications((prev) =>
        prev.map((item) => (item.id === notificationId ? { ...item, read: true } : item)),
      )
    } catch {
      // Keep UI responsive even if marking read fails.
    }
  }

  return (
    <Box
      sx={{
        height: isHomePage ? '100dvh' : undefined,
        minHeight: isHomePage ? undefined : '100vh',
        overflow: isHomePage ? 'hidden' : undefined,
        width: '100%',
        bgcolor: 'background.default',
        display: 'flex',
        flexDirection: 'column',
      }}
    >
      <TopToast toast={toast} onClose={() => setToast(null)} />
      {isApiLoading && <LoadingBar fixed />}
      <AppBar
        position="sticky"
        elevation={0}
        sx={{
          bgcolor: 'background.paper',
          borderTop: '1px solid',
          borderBottom: '1px solid',
          borderColor: mode === 'light' ? 'rgba(11,18,32,0.12)' : 'rgba(159,176,201,0.14)',
          overflow: 'visible',
          display: { xs: 'none', sm: 'block' },
          ...(isHomePage
            ? {
                position: 'static',
                maxHeight: hideTopChrome ? 0 : 56,
                overflow: 'hidden',
                borderTopWidth: hideTopChrome ? 0 : 1,
                borderBottomWidth: hideTopChrome ? 0 : 1,
                transition: 'max-height 220ms ease',
              }
            : {
                transform: hideTopChrome ? 'translateY(-110%)' : 'none',
                transition: 'transform 220ms ease',
              }),
        }}
      >
        <Container maxWidth="lg" sx={{ px: { xs: 2, md: 3 } }}>
          <Toolbar disableGutters sx={{ height: { xs: 48, sm: 52 }, minHeight: { xs: 48, sm: 52 }, gap: { xs: 0.5, sm: 2 }, overflow: 'visible' }}>
            <Box
              component={Link}
              to="/"
              aria-label="Kambumbu home"
              onClick={scrollToTop}
              sx={{ display: 'inline-flex', alignItems: 'center', minWidth: 0, flexShrink: 1 }}
            >
              <Box
                component="img"
                src={mode === 'light' ? '/kambumbu.png' : '/kambumbu-dark.png'}
                alt="Kambumbu"
                sx={{
                  height: { xs: 22, sm: 26, md: 30 },
                  maxWidth: { xs: 110, sm: 150, md: 180 },
                  width: 'auto',
                  display: 'block',
                  objectFit: 'contain',
                }}
              />
            </Box>

            <Box
              sx={{
                ml: 'auto',
                flex: '1 1 auto',
                minWidth: 0,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'flex-end',
                gap: { xs: 0.2, sm: 0.8 },
                overflow: 'hidden',
              }}
            >
              <Stack direction="row" spacing={{ xs: 0.1, sm: 0.5 }} sx={{ alignItems: 'center', minWidth: 0, flex: '0 1 auto', overflowX: 'auto', scrollbarWidth: 'none', '&::-webkit-scrollbar': { display: 'none' } }}>
                {navLinks.map((link) => {
                  const isActive =
                    link.to === '/'
                      ? location.pathname === '/'
                      : location.pathname === link.to || location.pathname.startsWith(`${link.to}/`)
                  return (
                    <Button
                      key={link.to}
                      component={NavLink}
                      to={link.to}
                      variant={isActive ? 'contained' : 'text'}
                      color={isActive ? 'primary' : 'inherit'}
                      sx={{
                        borderRadius: 999,
                        fontSize: { xs: '0.7rem', sm: '0.92rem' },
                        px: { xs: 0.65, sm: 1.25 },
                        py: { xs: 0.42, sm: 0.58 },
                        whiteSpace: 'nowrap',
                        minWidth: 0,
                        color: isActive ? '#06101c' : 'text.secondary',
                        '&:hover': {
                          backgroundColor: isActive ? 'primary.main' : 'rgba(159,176,201,0.1)',
                        },
                      }}
                    >
                      {t(link.key)}
                    </Button>
                  )
                })}
              </Stack>

              <Button
                color="inherit"
                onClick={() => setLanguage(language === 'en' ? 'sw' : 'en')}
                aria-label="Switch language"
                sx={{
                  color: 'text.secondary',
                  borderRadius: 999,
                  minWidth: 0,
                  px: { xs: 0.6, sm: 1 },
                  py: 0.58,
                  fontSize: '0.68rem',
                  fontWeight: 800,
                }}
              >
                {language === 'en' ? 'EN' : 'SW'}
              </Button>

              <Button
                color="inherit"
                onClick={() => setIsNotificationsOpen((prev) => !prev)}
                aria-label="Notifications"
                sx={{
                  color: 'text.secondary',
                  borderRadius: 999,
                  minWidth: 0,
                  px: { xs: 0.45, sm: 1.25 },
                  py: { xs: 0.42, sm: 0.58 },
                }}
              >
                <Badge badgeContent={unreadNotificationCount} color="primary" overlap="circular" max={99}>
                  <NotificationsNoneOutlinedIcon />
                </Badge>
              </Button>

              <Button
                color="inherit"
                onClick={() => setIsAuthOpen((prev) => !prev)}
                aria-label="Account"
                sx={{
                  color: 'text.secondary',
                  borderRadius: 999,
                  minWidth: 0,
                  px: 1.25,
                  py: 0.58,
                }}
              >
                {profileAvatar ? (
                  <Box
                    component="img"
                    src={profileAvatar}
                    alt="Account"
                    sx={{
                      width: 27,
                      height: 27,
                      borderRadius: '50%',
                      objectFit: 'cover',
                      border: '1.5px solid rgba(76,227,163,0.6)',
                    }}
                  />
                ) : (
                  <AccountCircleRoundedIcon />
                )}
              </Button>
            </Box>
          </Toolbar>
        </Container>
      </AppBar>

      <Box
        sx={{
          display: { xs: 'flex', sm: 'none' },
          alignItems: 'center',
          px: 2,
          pt: 1.2,
          pb: 0.8,
          // Keep the logo visible while the page scrolls, until the user
          // scrolls down and the top banner tucks away.
          position: isHomePage ? 'static' : 'sticky',
          top: 0,
          zIndex: 1100,
          bgcolor: 'background.paper',
          borderBottom: hideTopChrome && isHomePage ? '0' : '1px solid',
          borderColor: mode === 'light' ? 'rgba(11,18,32,0.12)' : 'rgba(159,176,201,0.14)',
          ...(isHomePage
            ? {
                maxHeight: hideTopChrome ? 0 : 44,
                overflow: 'hidden',
                transition: 'max-height 220ms ease',
              }
            : {
                transform: hideTopChrome ? 'translateY(-110%)' : 'none',
                transition: 'transform 220ms ease',
              }),
        }}
      >
        <Box
          component={Link}
          to="/"
          aria-label="Kambumbu home"
          onClick={scrollToTop}
          sx={{ display: 'inline-flex', lineHeight: 0 }}
        >
          <Box
            component="img"
            src={mode === 'light' ? '/kambumbu.png' : '/kambumbu-dark.png'}
            alt="Kambumbu"
            sx={{ height: 24, maxWidth: 150, width: 'auto', objectFit: 'contain' }}
          />
        </Box>
      </Box>

      {location.pathname.startsWith('/team-dashboard') && canAccessDashboard && (
        <Box
          component="nav"
          aria-label="Dashboard actions"
          sx={{
            display: { xs: 'none', sm: 'block' },
            position: 'sticky',
            top: { sm: 52 },
            zIndex: 1100,
            bgcolor: 'background.paper',
            borderBottom: '1px solid',
            borderColor: mode === 'light' ? 'rgba(11,18,32,0.12)' : 'rgba(159,176,201,0.14)',
            transform: hideTopChrome ? 'translateY(-52px)' : 'none',
            transition: 'transform 220ms ease',
          }}
        >
          <Container maxWidth="lg" sx={{ px: { xs: 2, md: 3 } }}>
            <Stack
              direction="row"
              spacing={1.6}
              sx={{
                py: 0.5,
                justifyContent: 'flex-end',
                overflowX: 'auto',
                scrollbarWidth: 'none',
                '&::-webkit-scrollbar': { display: 'none' },
              }}
            >
              {[
                { to: '/?create=match', label: 'Create match' },
                { to: '/team-dashboard?create=friendly', label: 'Request friendly' },
                { to: '/team-dashboard?create=team', label: 'Team profile' },
                { to: '/team-dashboard?create=result', label: 'Submit result' },
                { to: '/team-dashboard?create=tournament', label: 'Create tournament' },
                { to: '/team-dashboard?create=manage', label: 'Manage matches' },
              ].map((action) => (
                <Button
                  key={action.to}
                  component={NavLink}
                  to={action.to}
                  size="small"
                  variant="text"
                  sx={{
                    whiteSpace: 'nowrap',
                    fontSize: '0.68rem',
                    fontWeight: 700,
                    px: 1.1,
                    py: 0.2,
                    ml: 0,
                    borderRadius: 999,
                    color: mode === 'light' ? 'text.primary' : '#FFFFFF',
                    '&:hover': { bgcolor: 'action.hover', color: mode === 'light' ? '#0B1220' : '#FFFFFF' },
                    '&.active': { bgcolor: 'action.selected', color: mode === 'light' ? '#0B1220' : '#FFFFFF' },
                  }}
                >
                  {action.label}
                </Button>
              ))}
            </Stack>
          </Container>
        </Box>
      )}

      <Box
        component="nav"
        aria-label="Mobile navigation"
        sx={{
          display: { xs: 'flex', sm: 'none' },
          position: 'fixed',
          right: 0,
          bottom: 0,
          left: 0,
          zIndex: 1200,
          justifyContent: 'space-around',
          alignItems: 'center',
          px: 0.5,
          pt: 0.75,
          pb: 'calc(0.75rem + env(safe-area-inset-bottom))',
          bgcolor: mode === 'light' ? '#ffffff' : 'background.paper',
          borderTop: '1px solid',
          borderColor: mode === 'light' ? 'rgba(11,18,32,0.12)' : 'rgba(255,255,255,0.14)',
          boxShadow: 'none',
        }}
      >
        {navLinks.map((link) => {
          const isActive = link.to === '/' ? location.pathname === '/' : location.pathname.startsWith(link.to)
          return (
            <Button
              key={`mobile-${link.to}`}
              component={NavLink}
              to={link.to}
              sx={{
                minWidth: 0,
                flex: 1,
                flexDirection: 'column',
                gap: 0.2,
                px: 0.25,
                py: 0.35,
                color:
                  mode === 'light'
                    ? isActive
                      ? '#0b7a56'
                      : '#0b1220'
                    : isActive
                      ? 'primary.main'
                      : 'text.secondary',
                textTransform: 'none',
                fontSize: '0.64rem',
                fontWeight: isActive ? 700 : 500,
                whiteSpace: 'nowrap',
                '&:hover': { bgcolor: 'transparent', color: 'text.primary' },
              }}
            >
              {link.to === '/team-dashboard' ? <DashboardOutlinedIcon sx={{ fontSize: 26 }} />
                : link.to === '/admin' ? <AdminPanelSettingsOutlinedIcon sx={{ fontSize: 26 }} />
                  : link.to === '/' ? <HomeOutlinedIcon sx={{ fontSize: 26 }} />
                    : link.to === '/friendlies' ? <SportsSoccerOutlinedIcon sx={{ fontSize: 26 }} />
                      : link.to === '/team' ? <GroupsOutlinedIcon sx={{ fontSize: 26 }} />
                        : <EmojiEventsOutlinedIcon sx={{ fontSize: 26 }} />}
              {t(link.key)}
            </Button>
          )
        })}
        <Button
          onClick={() => setIsAuthOpen((prev) => !prev)}
          aria-label="Account"
          sx={{
            minWidth: 0,
            flex: 1,
            flexDirection: 'column',
            gap: 0.2,
            px: 0.25,
            py: 0.35,
            color: mode === 'light' ? '#0b1220' : 'text.secondary',
            textTransform: 'none',
            fontSize: '0.64rem',
            fontWeight: 500,
            whiteSpace: 'nowrap',
            '&:hover': { bgcolor: 'action.hover', color: mode === 'light' ? '#0b7a56' : 'text.primary' },
          }}
        >
          {profileAvatar ? (
            <Box
              component="img"
              src={profileAvatar}
              alt="Account"
              sx={{
                width: 26,
                height: 26,
                borderRadius: '50%',
                objectFit: 'cover',
                border: '1.5px solid rgba(76,227,163,0.6)',
              }}
            />
          ) : (
            <AccountCircleRoundedIcon sx={{ fontSize: 26 }} />
          )}
          Account
        </Button>
      </Box>

      <Drawer anchor="right" open={isAuthOpen} onClose={() => setIsAuthOpen(false)}>
        <Box sx={{ width: { xs: '90vw', sm: 390 }, p: 2.5, pb: '96px' }} role="presentation">
          <Stack direction="row" sx={{ mb: 2, alignItems: 'center', justifyContent: 'space-between' }}>
            <Typography variant="h6" sx={{ fontWeight: 800 }}>
              {loggedInUser ? t('account') : authView === 'login' ? t('login') : authView === 'forgot' ? 'Reset password' : t('register')}
            </Typography>
            <Stack direction="row" spacing={0.4} sx={{ alignItems: 'center' }}>
              <IconButton
                onClick={() => {
                  setIsAuthOpen(false)
                  setIsNotificationsOpen(true)
                }}
                aria-label="Notifications"
              >
                <Badge badgeContent={unreadNotificationCount} color="primary" overlap="circular" max={99}>
                  <NotificationsNoneOutlinedIcon />
                </Badge>
              </IconButton>
              <IconButton onClick={() => setIsAuthOpen(false)} aria-label="Close authentication drawer">
                <CloseRoundedIcon />
              </IconButton>
            </Stack>
          </Stack>

          {loggedInUser ? (
            <>
              <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center', mb: 1.2 }}>
                <IconButton
                  onClick={(event) => setAvatarMenuAnchor(event.currentTarget)}
                  aria-label="Profile photo options"
                  disabled={isSavingAvatar}
                  sx={{ position: 'relative', flexShrink: 0, p: 0, overflow: 'visible' }}
                >
                  <Box
                    sx={{
                      width: 66,
                      height: 66,
                      borderRadius: '50%',
                      overflow: 'hidden',
                      display: 'grid',
                      placeItems: 'center',
                      bgcolor: 'rgba(7,17,31,0.9)',
                      border: '2px solid rgba(76,227,163,0.55)',
                    }}
                  >
                    {profileAvatar ? (
                      <Box
                        component="img"
                        src={profileAvatar}
                        alt={`${loggedInUser} profile picture`}
                        sx={{ width: '100%', height: '100%', objectFit: 'cover' }}
                      />
                    ) : (
                      <AccountCircleRoundedIcon sx={{ fontSize: 44, color: 'rgba(159,176,201,0.55)' }} />
                    )}
                  </Box>
                  <Box
                    aria-hidden
                    sx={{
                      position: 'absolute',
                      right: -4,
                      bottom: -4,
                      width: 26,
                      height: 26,
                      borderRadius: '50%',
                      display: 'grid',
                      placeItems: 'center',
                      bgcolor: 'primary.main',
                      color: '#07111f',
                      border: '2px solid #0d1524',
                    }}
                  >
                    <PhotoCameraRoundedIcon sx={{ fontSize: 14 }} />
                  </Box>
                </IconButton>
                <Box sx={{ minWidth: 0, flex: 1 }}>
                  <Typography sx={{ fontWeight: 800, fontSize: '1.02rem', lineHeight: 1.15 }} noWrap>
                    {loggedInUser}
                  </Typography>
                  <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }} noWrap>
                    {loggedInEmail || loggedInPhone}
                  </Typography>
                  <Stack direction="row" spacing={0.6} sx={{ alignItems: 'center', mt: 0.5, flexWrap: 'wrap', rowGap: 0.4 }}>
                    <Chip
                      size="small"
                      label={myRoleLabel.toUpperCase()}
                      sx={{
                        height: 19,
                        fontSize: '0.6rem',
                        fontWeight: 800,
                        letterSpacing: '0.05em',
                        bgcolor: 'rgba(76,227,163,0.16)',
                        color: 'primary.main',
                        border: '1px solid rgba(76,227,163,0.4)',
                      }}
                    />
                    {loggedInSport && (
                      <Chip
                        size="small"
                        label={loggedInSport.toUpperCase()}
                        sx={{
                          height: 19,
                          fontSize: '0.6rem',
                          fontWeight: 700,
                          bgcolor: 'rgba(159,176,201,0.1)',
                          color: 'text.secondary',
                        }}
                      />
                    )}
                    {emailVerificationEnabled && (
                    <Chip
                      size="small"
                      label={emailVerified ? 'VERIFIED' : 'UNVERIFIED'}
                      onClick={emailVerified ? undefined : () => void handleResendVerification()}
                      sx={{
                        height: 19,
                        fontSize: '0.6rem',
                        fontWeight: 800,
                        letterSpacing: '0.04em',
                        bgcolor: emailVerified ? 'rgba(46,213,152,0.14)' : 'rgba(244,184,79,0.16)',
                        color: emailVerified ? '#2ed598' : '#f4b84f',
                        border: `1px solid ${emailVerified ? 'rgba(46,213,152,0.35)' : 'rgba(244,184,79,0.4)'}`,
                        cursor: emailVerified ? 'default' : 'pointer',
                      }}
                    />
                    )}
                  </Stack>
                </Box>
              </Stack>

              <Stack direction="row" spacing={0.6} sx={{ alignItems: 'center', mb: 1.2 }}>
                <Button
                  size="small"
                  variant="outlined"
                  onClick={toggleMode}
                  aria-label="Toggle colour mode"
                  sx={{ minWidth: 0, px: 1, py: 0.1, fontSize: '0.64rem', fontWeight: 800, ml: 'auto !important' }}
                >
                  {mode === 'dark' ? '☀ Light' : '☾ Dark'}
                </Button>
              </Stack>

              {!emailVerified && emailVerificationEnabled && (
                <Alert
                  severity="warning"
                  sx={{ mb: 1.4, py: 0.3, fontSize: '0.76rem' }}
                  action={
                    <Button
                      size="small"
                      color="inherit"
                      onClick={() => void handleResendVerification()}
                      disabled={isResendingVerification}
                      sx={{ fontSize: '0.7rem' }}
                    >
                      {isResendingVerification ? 'Sending…' : 'Resend'}
                    </Button>
                  }
                >
                  Verify your email to secure your account.
                </Alert>
              )}

              <Menu
                anchorEl={avatarMenuAnchor}
                open={Boolean(avatarMenuAnchor)}
                onClose={() => setAvatarMenuAnchor(null)}
                anchorOrigin={{ vertical: 'bottom', horizontal: 'left' }}
                transformOrigin={{ vertical: 'top', horizontal: 'left' }}
              >
                <MenuItem
                  onClick={() => {
                    setAvatarMenuAnchor(null)
                    avatarInputRef.current?.click()
                  }}
                  disabled={isSavingAvatar}
                  sx={{ fontSize: '0.82rem' }}
                >
                  {isSavingAvatar ? 'Saving…' : profileAvatar ? 'Change photo' : 'Add photo'}
                </MenuItem>
                {profileAvatar && (
                  <MenuItem
                    onClick={() => {
                      setAvatarMenuAnchor(null)
                      void handleRemoveAvatar()
                    }}
                    disabled={isSavingAvatar}
                    sx={{ fontSize: '0.82rem' }}
                  >
                    Remove photo
                  </MenuItem>
                )}
              </Menu>

              <input
                ref={avatarInputRef}
                type="file"
                accept="image/*"
                hidden
                onChange={handleAvatarChange}
              />

              <Stack spacing={0.8} sx={{ mb: 1.6 }}>
                <Typography variant="caption" color="text.secondary" sx={{ letterSpacing: '0.08em' }}>
                  SPORTS
                </Typography>
                {profileSports.length === 0 ? (
                  <Stack
                    direction="row"
                    spacing={0.5}
                    sx={{ alignItems: 'center', border: '1px solid', borderColor: 'divider', borderRadius: 2, px: 0.8, py: 0.6 }}
                  >
                    <Typography sx={{ fontSize: '0.7rem', color: 'text.secondary', pr: 0.5 }}>No sports yet</Typography>
                    <Button
                      size="small"
                      variant="text"
                      onClick={(event) => setSportsMenuAnchor(event.currentTarget)}
                      sx={{ fontSize: '0.66rem', minWidth: 0, px: 0.8 }}
                    >
                      + Add
                    </Button>
                  </Stack>
                ) : (
                  <Button
                    size="small"
                    variant="outlined"
                    onClick={(event) => setSportsMenuAnchor(event.currentTarget)}
                    disabled={isSavingSports}
                    sx={{ fontSize: '0.66rem', py: 0.2, px: 1, alignSelf: 'flex-start' }}
                  >
                    + Add / remove sport
                  </Button>
                )}
              </Stack>

              {profileSports.length > 0 && (
                <Stack
                  direction="row"
                  spacing={0.6}
                  sx={{ mb: 1.6, overflowX: 'auto', scrollbarWidth: 'none', '&::-webkit-scrollbar': { display: 'none' } }}
                >
                  {profileSports.map((sport) => (
                    <Chip
                      key={`tab-${sport}`}
                      label={sport}
                      size="small"
                      color={activeSport === sport ? 'primary' : 'default'}
                      variant={activeSport === sport ? 'filled' : 'outlined'}
                      onClick={() => setActiveSport(sport)}
                      sx={{ flexShrink: 0, height: 26, fontSize: '0.68rem', fontWeight: 700 }}
                    />
                  ))}
                </Stack>
              )}

              {sportStats && (
                <Card variant="outlined" sx={{ mb: 1.6 }}>
                  <CardContent sx={{ p: 1.4, '&:last-child': { pb: 1.4 } }}>
                    <Typography sx={{ fontSize: '0.6rem', letterSpacing: '0.1em', color: 'text.secondary', fontWeight: 800, mb: 0.8 }}>
                      {activeSport.toUpperCase()} RECORD
                    </Typography>
                    <Stack direction="row" spacing={1.6} sx={{ mb: sportStats.next ? 1 : 0 }}>
                      {[
                        { label: 'P', value: sportStats.played },
                        { label: 'W', value: sportStats.wins },
                        { label: 'D', value: sportStats.draws },
                        { label: 'L', value: sportStats.losses },
                      ].map((item) => (
                        <Box key={item.label}>
                          <Typography sx={{ fontWeight: 800, fontSize: '0.92rem', lineHeight: 1 }}>{item.value}</Typography>
                          <Typography sx={{ fontSize: '0.52rem', color: 'text.secondary', fontWeight: 800 }}>{item.label}</Typography>
                        </Box>
                      ))}
                    </Stack>
                    {sportStats.next && (
                      <Typography sx={{ fontSize: '0.7rem', color: 'text.secondary' }}>
                        Next: vs {sportStats.next.opponent} · {sportStats.next.when} · {sportStats.next.venue}
                      </Typography>
                    )}
                  </CardContent>
                </Card>
              )}

              <Menu
                anchorEl={sportsMenuAnchor}
                open={Boolean(sportsMenuAnchor)}
                onClose={() => setSportsMenuAnchor(null)}
              >
                {SPORTS.map((sport) => {
                  const selected = profileSports.includes(sport)
                  return (
                    <MenuItem
                      key={sport}
                      selected={selected}
                      onClick={() => {
                        const next = selected
                          ? profileSports.filter((entry) => entry !== sport)
                          : [...profileSports, sport]
                        setProfileSports(next)
                        setSportsMenuAnchor(null)
                        void handleSaveSports(next)
                      }}
                      sx={{ fontSize: '0.74rem' }}
                    >
                      <Stack direction="row" spacing={1} sx={{ alignItems: 'center', width: '100%' }}>
                        <Box sx={{ flex: 1 }}>{sport}</Box>
                        {selected && <Typography sx={{ fontSize: '0.6rem', color: 'primary.main' }}>✓</Typography>}
                      </Stack>
                    </MenuItem>
                  )
                })}
              </Menu>

              <Stack direction="row" spacing={1} sx={{ mb: 1.6 }}>
                <Button
                  size="small"
                  variant="outlined"
                  onClick={() => {
                    const link = `${window.location.origin}/join?from=${encodeURIComponent(loggedInUser ?? '')}`
                    setFriendInviteLink(link)
                    setFriendInviteCopied(false)
                  }}
                >
                  Invite a friend
                </Button>
              </Stack>


              {!isRefereeAccount && !isIndividualSport(activeSport) && (
              <Card
                variant="outlined"
                sx={{
                  mb: 2,
                  borderColor: 'rgba(76,227,163,0.3)',
                  background:
                    'linear-gradient(135deg, rgba(76,227,163,0.10) 0%, rgba(76,227,163,0.02) 45%, transparent 100%)',
                  overflow: 'hidden',
                }}
              >
                <CardContent sx={{ p: 1.8, '&:last-child': { pb: 1.8 } }}>

                  {myTeamName ? (
                    <Stack spacing={1.5}>
                      <Stack direction="row" spacing={1.3} sx={{ alignItems: 'center' }}>
                        <Box sx={{ minWidth: 0 }}>
                          <Typography sx={{ fontWeight: 800, fontSize: '1.02rem', lineHeight: 1.15 }} noWrap>
                            {myTeamName}
                          </Typography>
                          {(myTeamCounty || myTeamGround) && (
                            <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }} noWrap>
                              {[myTeamCounty, myTeamGround].filter(Boolean).join(' • ')}
                            </Typography>
                          )}
                        </Box>
                      </Stack>

                      <Box
                        sx={{
                          display: 'grid',
                          gridTemplateColumns: 'repeat(6, minmax(0, 1fr))',
                          border: '1px solid',
                          borderColor: 'divider',
                          borderRadius: 1.6,
                          overflow: 'hidden',
                          bgcolor: 'background.default',
                        }}
                      >
                        {[
                          { label: 'P', value: myTeamStats.played, accent: undefined },
                          { label: 'W', value: myTeamStats.wins, accent: '#4ce3a3' },
                          { label: 'D', value: myTeamStats.draws, accent: '#facc15' },
                          { label: 'L', value: myTeamStats.losses, accent: '#ff8a94' },
                          { label: 'GF', value: myTeamStats.goalsFor, accent: undefined },
                          { label: 'GA', value: myTeamStats.goalsAgainst, accent: undefined },
                        ].map((stat, index) => (
                          <Box
                            key={stat.label}
                            sx={{
                              py: 0.7,
                              textAlign: 'center',
                              borderLeft: index === 0 ? 'none' : '1px solid',
                              borderColor: 'divider',
                            }}
                          >
                            <Typography sx={{ fontWeight: 800, fontSize: '0.82rem', lineHeight: 1.1, color: stat.accent ?? 'text.primary' }}>
                              {stat.value}
                            </Typography>
                            <Typography sx={{ fontSize: '0.5rem', letterSpacing: '0.1em', color: 'text.secondary', fontWeight: 800 }}>
                              {stat.label}
                            </Typography>
                          </Box>
                        ))}
                      </Box>

                      <Stack spacing={0.5}>
                        {myTeamStats.lastResult && (
                          <Typography variant="caption" color="text.secondary">
                            Last: {myTeamStats.lastResult.outcome} {myTeamStats.lastResult.score} vs{' '}
                            {myTeamStats.lastResult.opponent}
                          </Typography>
                        )}
                        {myTeamStats.topScorer && (
                          <Typography variant="caption" sx={{ color: 'text.primary' }}>
                            ⚽ Top scorer: {myTeamStats.topScorer.name} — {myTeamStats.topScorer.goals}{' '}
                            {myTeamStats.topScorer.goals === 1 ? 'goal' : 'goals'}
                          </Typography>
                        )}
                      </Stack>

                      <Stack direction="row" spacing={1}>
                        <Button
                          component={NavLink}
                          to="/team-dashboard"
                          variant="outlined"
                          size="small"
                          onClick={() => setIsAuthOpen(false)}
                          sx={{ flex: 1 }}
                        >
                          Team dashboard
                        </Button>
                        <Button
                          component={NavLink}
                          to="/archive"
                          variant="text"
                          size="small"
                          onClick={() => setIsAuthOpen(false)}
                        >
                          Archive
                        </Button>
                      </Stack>
                    </Stack>
                  ) : (
                    <Alert severity="info" sx={{ py: 0.4, fontSize: '0.8rem' }}>
                      No team on this account yet. Set one below to track wins, goals and top scorers.
                    </Alert>
                  )}
                </CardContent>
              </Card>

              )}

              {followedTeams.length > 0 && (
                <Card variant="outlined" sx={{ mb: 2 }}>
                  <CardContent sx={{ p: 1.8, '&:last-child': { pb: 1.8 } }}>
                    <Typography
                      variant="overline"
                      sx={{ color: 'text.secondary', letterSpacing: '0.12em', display: 'block', mb: 1 }}
                    >
                      Following
                    </Typography>
                    <Stack spacing={0.7}>
                      {followedTeams.map((teamName) => {
                        const nextMatch = matches
                          .filter(
                            (match) =>
                              !hasRecordedScore(match.homeScore, match.awayScore) &&
                              (match.homeTeam.toLowerCase() === teamName.toLowerCase() ||
                                match.awayTeam.toLowerCase() === teamName.toLowerCase()) &&
                              new Date(match.kickoff).getTime() > Date.now(),
                          )
                          .sort((a, b) => new Date(a.kickoff).getTime() - new Date(b.kickoff).getTime())[0]

                        return (
                          <Stack
                            key={teamName}
                            direction="row"
                            spacing={1}
                            sx={{ alignItems: 'center', justifyContent: 'space-between' }}
                          >
                            <Box sx={{ minWidth: 0 }}>
                              <Typography sx={{ fontSize: '0.8rem', fontWeight: 700 }} noWrap>
                                {teamName}
                              </Typography>
                              <Typography variant="caption" color="text.secondary" noWrap sx={{ display: 'block' }}>
                                {nextMatch
                                  ? `Next: vs ${nextMatch.homeTeam.toLowerCase() === teamName.toLowerCase() ? nextMatch.awayTeam : nextMatch.homeTeam} · ${formatKickoffLabel(nextMatch.kickoff)}`
                                  : 'No upcoming match'}
                              </Typography>
                            </Box>
                            <IconButton
                              size="small"
                              aria-label={`Unfollow ${teamName}`}
                              onClick={() => void handleUnfollow(teamName)}
                              sx={{ p: 0.3 }}
                            >
                              <CloseRoundedIcon sx={{ fontSize: '0.9rem' }} />
                            </IconButton>
                          </Stack>
                        )
                      })}
                    </Stack>
                  </CardContent>
                </Card>
              )}

              {isRefereeAccount ? (
                <Card variant="outlined" sx={{ mb: 2 }}>
                  <CardContent sx={{ p: 1.8, '&:last-child': { pb: 1.8 } }}>
                    <Stack direction="row" sx={{ alignItems: 'center', justifyContent: 'space-between', mb: 1.1 }}>
                      <Typography variant="overline" sx={{ color: 'text.secondary', letterSpacing: '0.12em' }}>
                        Booked games
                      </Typography>
                      <Chip
                        size="small"
                        label={refereeBookings.length}
                        sx={{ height: 18, fontSize: '0.62rem', fontWeight: 800 }}
                      />
                    </Stack>

                    {refereeBookings.length === 0 ? (
                      <Typography variant="body2" color="text.secondary" sx={{ fontSize: '0.82rem' }}>
                        No games booked for you yet. Teams choose a referee when they request a friendly.
                      </Typography>
                    ) : (
                      <Stack spacing={1}>
                        {refereeBookings.map((booking) => {
                          const refereeState = booking.report
                            ? { label: 'REPORTED', bg: 'rgba(76,227,163,0.2)', color: '#4ce3a3' }
                            : booking.refereeStatus === 'accepted'
                              ? { label: 'CONFIRMED', bg: 'rgba(76,227,163,0.16)', color: '#4ce3a3' }
                              : booking.refereeStatus === 'declined'
                                ? { label: 'DECLINED', bg: 'rgba(255,107,117,0.14)', color: '#ff8a94' }
                                : { label: 'AWAITING REPLY', bg: 'rgba(250,204,21,0.14)', color: '#facc15' }

                          const busy = refereeActionId === booking.id

                          return (
                            <Box
                              key={booking.id}
                              sx={{
                                border: '1px solid rgba(159,176,201,0.16)',
                                borderRadius: 1.6,
                                p: 1.1,
                                bgcolor: 'background.paper',
                              }}
                            >
                              <Stack
                                direction="row"
                                spacing={1}
                                sx={{ alignItems: 'center', justifyContent: 'space-between' }}
                              >
                                <Box sx={{ minWidth: 0 }}>
                                  <Typography sx={{ fontWeight: 700, fontSize: '0.85rem' }} noWrap>
                                    {booking.requesterTeam} vs {booking.recipientTeam}
                                  </Typography>
                                  <Typography
                                    variant="caption"
                                    color="text.secondary"
                                    sx={{ display: 'block' }}
                                    noWrap
                                  >
                                    {formatBookingWhen(booking.preferredDate, booking.preferredTime)} ·{' '}
                                    {booking.location}
                                  </Typography>
                                </Box>
                                <Chip
                                  size="small"
                                  label={refereeState.label}
                                  sx={{
                                    height: 19,
                                    fontSize: '0.53rem',
                                    fontWeight: 800,
                                    bgcolor: refereeState.bg,
                                    color: refereeState.color,
                                  }}
                                />
                              </Stack>

                              {booking.report ? (
                                <Typography sx={{ mt: 0.8, fontSize: '0.72rem', color: 'text.secondary' }}>
                                  Reported {booking.report.homeScore} – {booking.report.awayScore}
                                  {booking.report.notes ? ` · ${booking.report.notes}` : ''}
                                </Typography>
                              ) : (
                                <Stack direction="row" spacing={0.6} sx={{ mt: 0.9 }}>
                                  {booking.refereeStatus !== 'accepted' && (
                                    <Button
                                      size="small"
                                      variant="contained"
                                      disabled={busy}
                                      onClick={() => void handleRefereeRespond(booking.id, 'accepted')}
                                      sx={{ fontSize: '0.66rem', py: 0.2, px: 1 }}
                                    >
                                      Accept
                                    </Button>
                                  )}
                                  {booking.refereeStatus !== 'declined' && (
                                    <Button
                                      size="small"
                                      variant="outlined"
                                      color="inherit"
                                      disabled={busy}
                                      onClick={() => void handleRefereeRespond(booking.id, 'declined')}
                                      sx={{ fontSize: '0.66rem', py: 0.2, px: 1 }}
                                    >
                                      Decline
                                    </Button>
                                  )}
                                  <Button
                                    size="small"
                                    variant="text"
                                    disabled={busy}
                                    onClick={() => {
                                      setReportBooking(booking)
                                      setReportHomeScore('')
                                      setReportAwayScore('')
                                      setReportNotes('')
                                    }}
                                    sx={{ fontSize: '0.66rem', py: 0.2, px: 1 }}
                                  >
                                    Report score
                                  </Button>
                                </Stack>
                              )}
                            </Box>
                          )
                        })}
                      </Stack>
                    )}
                  </CardContent>
                </Card>
              ) : (
              <Card variant="outlined" sx={{ mb: 2 }}>
                <CardContent sx={{ p: 1.8, '&:last-child': { pb: 1.8 } }}>
                  <Stack direction="row" sx={{ alignItems: 'center', justifyContent: 'space-between', mb: 1.1 }}>
                    <Typography variant="overline" sx={{ color: 'text.secondary', letterSpacing: '0.12em' }}>
                      Upcoming games
                    </Typography>
                    <Chip
                      size="small"
                      label={upcomingMatches.length}
                      sx={{ height: 18, fontSize: '0.62rem', fontWeight: 800 }}
                    />
                  </Stack>

                  {upcomingMatches.length === 0 ? (
                    <Typography variant="body2" color="text.secondary" sx={{ fontSize: '0.82rem' }}>
                      {myTeamName ? 'No upcoming games.' : 'Nothing scheduled.'}
                    </Typography>
                  ) : (
                    <Stack spacing={1}>
                      {upcomingMatches.map((match) => {
                        const homeSide =
                          match.homeTeam.trim().toLowerCase() === myTeamName.toLowerCase()
                        const opponent = homeSide ? match.awayTeam : match.homeTeam
                        const isLive = new Date(match.kickoff).getTime() <= Date.now()
                        return (
                          <Box
                            key={match.id}
                            sx={{
                              border: '1px solid rgba(159,176,201,0.16)',
                              borderRadius: 1.6,
                              p: 1.1,
                              bgcolor: isLive ? 'rgba(250,204,21,0.06)' : 'rgba(21,31,51,0.55)',
                            }}
                          >
                            <Stack direction="row" spacing={1} sx={{ alignItems: 'center', justifyContent: 'space-between' }}>
                              <Box sx={{ minWidth: 0 }}>
                                <Typography sx={{ fontWeight: 700, fontSize: '0.85rem' }} noWrap>
                                  {myTeamName ? (homeSide ? 'vs ' : 'at ') : ''}
                                  {opponent}
                                </Typography>
                                <Typography
                                  variant="caption"
                                  color="text.secondary"
                                  sx={{ display: 'block' }}
                                  noWrap
                                >
                                  {formatKickoffLabel(match.kickoff)} · {match.venue || 'Venue TBC'}
                                </Typography>
                              </Box>
                              <Chip
                                size="small"
                                label={isLive ? 'LIVE' : homeSide ? 'HOME' : 'AWAY'}
                                sx={{
                                  height: 19,
                                  fontSize: '0.58rem',
                                  fontWeight: 800,
                                  bgcolor: isLive ? 'rgba(250,204,21,0.16)' : 'rgba(159,176,201,0.1)',
                                  color: isLive ? '#facc15' : '#a7b3c9',
                                }}
                              />
                            </Stack>
                          </Box>
                        )
                      })}
                    </Stack>
                  )}
                </CardContent>
              </Card>

              )}

              {isRefereeAccount && (openRefereeGames.friendlies.length > 0 || openRefereeGames.matches.length > 0) && (
                <Card variant="outlined" sx={{ mb: 2, borderColor: 'rgba(250,204,21,0.3)' }}>
                  <CardContent sx={{ p: 1.8, '&:last-child': { pb: 1.8 } }}>
                    <Stack direction="row" sx={{ alignItems: 'center', justifyContent: 'space-between', mb: 1 }}>
                      <Typography variant="overline" sx={{ color: 'text.secondary', letterSpacing: '0.12em' }}>
                        Referee wanted
                      </Typography>
                      <Chip
                        size="small"
                        label={openRefereeGames.friendlies.length + openRefereeGames.matches.length}
                        sx={{ height: 18, fontSize: '0.62rem', fontWeight: 800, bgcolor: 'rgba(250,204,21,0.16)', color: '#facc15' }}
                      />
                    </Stack>

                    <Stack spacing={0.8}>
                      {openRefereeGames.friendlies.slice(0, 4).map((game) => (
                        <Stack
                          key={`open-friendly-${game.id}`}
                          direction="row"
                          spacing={1}
                          sx={{ alignItems: 'center', justifyContent: 'space-between' }}
                        >
                          <Box sx={{ minWidth: 0 }}>
                            <Typography sx={{ fontSize: '0.78rem', fontWeight: 700 }} noWrap>
                              {game.requesterTeam} vs {game.recipientTeam}
                            </Typography>
                            <Typography variant="caption" color="text.secondary" noWrap sx={{ display: 'block' }}>
                              {formatBookingWhen(game.preferredDate, game.preferredTime)} · {game.location}
                            </Typography>
                          </Box>
                          <Button
                            size="small"
                            variant="contained"
                            disabled={claimingId === game.id}
                            onClick={() => void handleClaimGame('friendly', game.id)}
                            sx={{ fontSize: '0.64rem', py: 0.2, px: 1 }}
                          >
                            {claimingId === game.id ? '…' : 'Claim'}
                          </Button>
                        </Stack>
                      ))}
                      {openRefereeGames.matches.slice(0, 4).map((game) => (
                        <Stack
                          key={`open-match-${game.id}`}
                          direction="row"
                          spacing={1}
                          sx={{ alignItems: 'center', justifyContent: 'space-between' }}
                        >
                          <Box sx={{ minWidth: 0 }}>
                            <Typography sx={{ fontSize: '0.78rem', fontWeight: 700 }} noWrap>
                              {game.homeTeam} vs {game.awayTeam}
                            </Typography>
                            <Typography variant="caption" color="text.secondary" noWrap sx={{ display: 'block' }}>
                              {formatKickoffLabel(game.kickoff)} · {game.venue}
                            </Typography>
                          </Box>
                          <Button
                            size="small"
                            variant="contained"
                            disabled={claimingId === game.id}
                            onClick={() => void handleClaimGame('match', game.id)}
                            sx={{ fontSize: '0.64rem', py: 0.2, px: 1 }}
                          >
                            {claimingId === game.id ? '…' : 'Claim'}
                          </Button>
                        </Stack>
                      ))}
                    </Stack>
                  </CardContent>
                </Card>
              )}



              <Box
                sx={{
                  position: 'fixed',
                  bottom: 0,
                  right: 0,
                  width: { xs: '90vw', sm: 390 },
                  px: 2.5,
                  pt: 1.2,
                  pb: 'calc(0.75rem + env(safe-area-inset-bottom))',
                  bgcolor: 'background.paper',
                  borderTop: '1px solid',
                  borderColor: 'divider',
                  zIndex: 1300,
                }}
              >
                <Button onClick={handleLogout} variant="outlined" fullWidth>
                  Logout
                </Button>
              </Box>
            </>
          ) : authView === 'login' ? (
            <Box component="form" onSubmit={handleLogin} sx={{ display: 'grid', gap: 1.5 }}>
              {registerNotice && emailVerificationEnabled && (
                <Alert
                  severity={registerNotice.sent ? 'info' : 'warning'}
                  onClose={() => setRegisterNotice(null)}
                  sx={{ fontSize: '0.78rem', py: 0.3 }}
                  action={
                    <Button
                      size="small"
                      color="inherit"
                      onClick={async () => {
                        try {
                          const response = await api.resendVerificationEmail(registerNotice.email)
                          setToast({
                            message:
                              response.deliveryConfigured === false
                                ? 'Email delivery is not set up on this server yet.'
                                : response.message,
                            severity: 'info',
                          })
                        } catch {
                          setToast({ message: 'Could not resend the link.', severity: 'error' })
                        }
                      }}
                      sx={{ fontSize: '0.7rem' }}
                    >
                      Resend
                    </Button>
                  }
                >
                  {registerNotice.sent
                    ? `We sent a verification link to ${registerNotice.email}. Open it to verify your account.`
                    : `Your account was created, but the verification email to ${registerNotice.email} could not be sent. Use Resend to try again.`}
                </Alert>
              )}
              <TextField
                type="text"
                label="Email or phone"
                value={loginEmail}
                onChange={(event) => setLoginEmail(event.target.value)}
                placeholder="07XXXXXXXX or name@email.com"
                required
              />
              <PasswordField
                label="Password"
                value={loginPassword}
                onChange={(event) => setLoginPassword(event.target.value)}
                placeholder="********"
                required
              />
              <Button type="submit" variant="contained" size="large">
                Login
              </Button>
              <Typography variant="body2" color="text.secondary">
                <Button
                  onClick={() => {
                    setForgotEmail(loginEmail)
                    setAuthView('forgot')
                  }}
                  variant="text"
                  size="small"
                  sx={{ p: 0, minWidth: 0 }}
                >
                  Forgot password?
                </Button>
                {emailVerificationEnabled && (
                  <>
                    {' · '}
                    <Button
                      onClick={async () => {
                        const email = loginEmail.trim().toLowerCase()
                        if (!email) {
                          setToast({ message: 'Enter your email first.', severity: 'error' })
                          return
                        }
                        try {
                          const response = await api.resendVerificationEmail(email)
                          setToast({
                            message:
                              response.deliveryConfigured === false
                                ? 'Email delivery is not set up on this server yet.'
                                : response.message,
                            severity: 'info',
                          })
                        } catch {
                          setToast({ message: 'Could not resend the link.', severity: 'error' })
                        }
                      }}
                      variant="text"
                      size="small"
                      sx={{ p: 0, minWidth: 0 }}
                    >
                      Resend verification
                    </Button>
                  </>
                )}
              </Typography>
              <Typography variant="body2" color="text.secondary">
                No account yet?{' '}
                <Button onClick={() => setAuthView('register')} variant="text" size="small" sx={{ p: 0, minWidth: 0 }}>
                  Register
                </Button>
              </Typography>
            </Box>
          ) : authView === 'forgot' ? (
            <Box component="form" onSubmit={handleForgotPassword} sx={{ display: 'grid', gap: 1.5 }}>
              <Typography variant="body2" color="text.secondary">
                Enter the email on your account and we will send a link to choose a new password.
              </Typography>
              <TextField
                type="email"
                label="Email"
                value={forgotEmail}
                onChange={(event) => setForgotEmail(event.target.value)}
                placeholder="name@email.com"
                required
              />
              <Button type="submit" variant="contained" size="large" disabled={isSendingReset}>
                {isSendingReset ? 'Sending…' : 'Send reset link'}
              </Button>
              <Typography variant="body2" color="text.secondary">
                <Button onClick={() => setAuthView('login')} variant="text" size="small" sx={{ p: 0, minWidth: 0 }}>
                  Back to login
                </Button>
              </Typography>
            </Box>
          ) : (
            <Box component="form" onSubmit={handleRegister} sx={{ display: 'grid', gap: 1.5 }}>
              <TextField
                label="Name"
                value={registerName}
                onChange={(event) => setRegisterName(event.target.value)}
                placeholder="Your name"
                required
              />
              <TextField
                label="Phone number or email"
                value={registerContact}
                onChange={(event) => setRegisterContact(event.target.value)}
                placeholder="07XXXXXXXX or name@email.com"
                helperText="You will log in with this."
                required
              />
              <FormControl required>
                <InputLabel id="register-role-label">Role</InputLabel>
                <Select
                  labelId="register-role-label"
                  value={registerRole}
                  label="Role"
                  onChange={(event) => setRegisterRole(event.target.value)}
                >
                  <MenuItem value="TM">TM</MenuItem>
                  <MenuItem value="Coach">COACH</MenuItem>
                  <MenuItem value="captain">CAPTAIN</MenuItem>
                  <MenuItem value="player">PLAYER</MenuItem>
                  <MenuItem value="Referee">REFEREE</MenuItem>
                  <MenuItem value="Fan">FAN</MenuItem>
                </Select>
              </FormControl>
              <FormControl required>
                <InputLabel id="register-sport-label">Sport</InputLabel>
                <Select
                  labelId="register-sport-label"
                  value={registerSport}
                  label="Sport"
                  onChange={(event) => setRegisterSport(event.target.value)}
                >
                  {sports.map((sport) => (
                    <MenuItem key={sport} value={sport}>
                      {sport}
                    </MenuItem>
                  ))}
                </Select>
              </FormControl>
              <PasswordField
                label="Password"
                value={registerPassword}
                onChange={(event) => setRegisterPassword(event.target.value)}
                placeholder="Create password"
                required
              />
              <PasswordField
                label="Confirm password"
                value={registerConfirm}
                onChange={(event) => setRegisterConfirm(event.target.value)}
                placeholder="Repeat password"
                required
              />
              <Button type="submit" variant="contained" size="large">
                Register
              </Button>
              <Typography variant="body2" color="text.secondary">
                Already have an account?{' '}
                <Button onClick={() => setAuthView('login')} variant="text" size="small" sx={{ p: 0, minWidth: 0 }}>
                  Login
                </Button>
              </Typography>
            </Box>
          )}

        </Box>
      </Drawer>

      <Drawer anchor="right" open={isNotificationsOpen} onClose={() => setIsNotificationsOpen(false)}>
        <Box sx={{ width: { xs: '90vw', sm: 390 }, p: 2.5, pb: '96px' }} role="presentation">
          <Stack direction="row" sx={{ mb: 2, alignItems: 'center', justifyContent: 'space-between' }}>
            <Typography variant="h6" sx={{ fontWeight: 800 }}>
              Notifications
            </Typography>
            <IconButton onClick={() => setIsNotificationsOpen(false)} aria-label="Close notifications drawer">
              <CloseRoundedIcon />
            </IconButton>
          </Stack>

          {!loggedInUser ? (
            <Alert severity="info">Log in to see your notifications.</Alert>
          ) : notifications.length === 0 ? (
            <Alert severity="info">You do not have any notifications yet.</Alert>
          ) : (
            <Stack spacing={1.4}>
              {notifications.map((notification) => (
                <Box
                  key={notification.id}
                  onClick={() => void handleNotificationRead(notification.id, notification.read)}
                  sx={{
                    border: '1px solid rgba(159,176,201,0.16)',
                    borderRadius: 2,
                    p: 1.5,
                    bgcolor: notification.read ? 'transparent' : 'rgba(76,227,163,0.08)',
                    cursor: 'pointer',
                  }}
                >
                  <Stack direction="row" sx={{ justifyContent: 'space-between', gap: 2 }}>
                    <Box>
                      <Typography sx={{ fontWeight: 700 }}>{notification.title}</Typography>
                      <Typography variant="body2" color="text.secondary">
                        {notification.message}
                      </Typography>
                    </Box>
                    <Badge variant="dot" color="primary" invisible={notification.read} />
                  </Stack>
                  {(() => {
                    if (notification.type !== 'match-created' || !notification.relatedMatchId) {
                      return null
                    }
                    const match = matches.find((entry) => entry.id === notification.relatedMatchId)
                    if (!match) {
                      return null
                    }
                    // Only the invited club's management can answer the invitation.
                    const isInvited =
                      Boolean(myTeamName) &&
                      match.awayTeam === myTeamName &&
                      isManagementRole(loggedInRole)
                    if (!isInvited) {
                      return null
                    }
                    const answered = matchInviteResponses[match.id]
                    const status: string = answered ?? match.status
                    if (status !== 'pending') {
                      return (
                        <Stack direction="row" spacing={0.8} sx={{ mt: 0.9, alignItems: 'center' }} onClick={(event) => event.stopPropagation()}>
                          <Chip
                            size="small"
                            label={status === 'declined' ? 'DECLINED' : 'ACCEPTED'}
                            color={status === 'declined' ? 'default' : 'success'}
                            sx={{ fontWeight: 800, fontSize: '0.62rem' }}
                          />
                          <Typography sx={{ fontSize: '0.68rem', color: 'text.secondary' }}>
                            {status === 'declined' ? 'You declined this fixture.' : 'This fixture is confirmed.'}
                          </Typography>
                        </Stack>
                      )
                    }
                    return (
                      <Stack spacing={0.7} sx={{ mt: 0.9 }} onClick={(event) => event.stopPropagation()}>
                        <Typography sx={{ fontSize: '0.7rem', color: 'text.secondary' }}>
                          Proposed: {new Date(match.kickoff).toLocaleString()} · {match.venue}
                        </Typography>
                        <Stack direction="row" spacing={0.8}>
                          <Button
                            size="small"
                            variant="contained"
                            sx={{ fontSize: '0.66rem', py: 0.2, px: 1 }}
                            onClick={() => void respondToMatchInvite(match.id, 'accept')}
                          >
                            Accept fixture
                          </Button>
                          <Button
                            size="small"
                            variant="outlined"
                            color="inherit"
                            sx={{ fontSize: '0.66rem', py: 0.2, px: 1 }}
                            onClick={() => openInviteReschedule(match.id, match.kickoff)}
                          >
                            Reschedule
                          </Button>
                          <Button
                            size="small"
                            variant="outlined"
                            color="inherit"
                            sx={{ fontSize: '0.66rem', py: 0.2, px: 1 }}
                            onClick={() => void respondToMatchInvite(match.id, 'decline')}
                          >
                            Decline
                          </Button>
                        </Stack>
                      </Stack>
                    )
                  })()}
                  {(() => {
                    if (notification.type !== 'friendly-request' || !notification.relatedFriendlyRequestId) {
                      return null
                    }
                    const related = friendlies.find(
                      (friendly) => friendly.id === notification.relatedFriendlyRequestId,
                    )
                    // If the request isn't in the loaded list yet, keep the legacy buttons.
                    const isRecipient = related
                      ? related.recipientAccountId === loggedInAccountId ||
                        // Any captain, TM or coach of the invited club can answer.
                        (related.opponentType !== 'player' &&
                          isManagementRole(loggedInRole) &&
                          Boolean(myTeamName) &&
                          related.recipientTeam === myTeamName)
                      : true
                    const status =
                      friendlyResponses[notification.relatedFriendlyRequestId] ?? related?.status
                    if (!isRecipient) {
                      return null
                    }
                    if (status === 'accepted' || status === 'declined') {
                      return (
                        <Stack direction="row" spacing={0.8} sx={{ mt: 0.9, alignItems: 'center' }} onClick={(event) => event.stopPropagation()}>
                          <Chip
                            size="small"
                            label={status === 'accepted' ? 'CONFIRMED' : 'DECLINED'}
                            color={status === 'accepted' ? 'success' : 'default'}
                            sx={{ fontWeight: 800, fontSize: '0.62rem' }}
                          />
                          <Typography sx={{ fontSize: '0.68rem', color: 'text.secondary' }}>
                            {status === 'accepted' ? 'This friendly is confirmed.' : 'You declined this request.'}
                          </Typography>
                        </Stack>
                      )
                    }
                    return (
                      <Stack direction="row" spacing={0.8} sx={{ mt: 0.9 }} onClick={(event) => event.stopPropagation()}>
                        <Button
                          size="small"
                          variant="contained"
                          sx={{ fontSize: '0.66rem', py: 0.2, px: 1 }}
                          onClick={() => void respondToFriendlyRequest(notification, 'accept')}
                        >
                          Accept
                        </Button>
                        <Button
                          size="small"
                          variant="outlined"
                          color="inherit"
                          sx={{ fontSize: '0.66rem', py: 0.2, px: 1 }}
                          onClick={() => void respondToFriendlyRequest(notification, 'decline')}
                        >
                          Decline
                        </Button>
                        <Button
                          size="small"
                          variant="text"
                          sx={{ fontSize: '0.66rem', py: 0.2, px: 1 }}
                          onClick={() => {
                            setIsNotificationsOpen(false)
                            navigate('/friendlies')
                          }}
                        >
                          Change date
                        </Button>
                      </Stack>
                    )
                  })()}
                  <Divider sx={{ my: 1.2 }} />
                  <Typography variant="caption" color="text.secondary">
                    {new Date(notification.createdAt).toLocaleString()}
                  </Typography>
                </Box>
              ))}
            </Stack>
          )}
        </Box>
      </Drawer>

      <Dialog open={Boolean(reportBooking)} onClose={() => setReportBooking(null)} fullWidth maxWidth="xs">
        <DialogTitle sx={{ fontSize: '0.95rem', fontWeight: 800 }}>Match report</DialogTitle>
        <DialogContent>
          {reportBooking && (
            <Stack spacing={1.4} sx={{ mt: 0.5 }}>
              <Typography sx={{ fontSize: '0.8rem', color: 'text.secondary' }}>
                {reportBooking.requesterTeam} vs {reportBooking.recipientTeam} ·{' '}
                {formatBookingWhen(reportBooking.preferredDate, reportBooking.preferredTime)}
              </Typography>
              <Stack direction="row" spacing={1.2}>
                <TextField
                  label={reportBooking.requesterTeam}
                  type="number"
                  size="small"
                  value={reportHomeScore}
                  onChange={(event) => setReportHomeScore(event.target.value)}
                  slotProps={{ htmlInput: { min: 0 } }}
                  fullWidth
                />
                <TextField
                  label={reportBooking.recipientTeam}
                  type="number"
                  size="small"
                  value={reportAwayScore}
                  onChange={(event) => setReportAwayScore(event.target.value)}
                  slotProps={{ htmlInput: { min: 0 } }}
                  fullWidth
                />
              </Stack>
              <TextField
                label="Notes (optional)"
                size="small"
                multiline
                rows={2}
                value={reportNotes}
                onChange={(event) => setReportNotes(event.target.value)}
              />
            </Stack>
          )}
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setReportBooking(null)} size="small">
            Cancel
          </Button>
          <Button
            variant="contained"
            size="small"
            onClick={() => void handleSubmitRefereeReport()}
            disabled={isSubmittingReport}
          >
            {isSubmittingReport ? 'Sending…' : 'Submit report'}
          </Button>
        </DialogActions>
      </Dialog>

      <Container
        maxWidth="lg"
        sx={{
          py: 4,
          pb: isHomePage ? { xs: 2, sm: 4 } : { xs: 12, sm: 4 },
          px: { xs: 2, md: 3 },
          flex: 1,
          width: '100%',
          ...(isHomePage
            ? { minHeight: 0, display: 'flex', flexDirection: 'column', overflow: 'hidden' }
            : {}),
        }}
      >
        {loggedInUser && !emailVerified && emailVerificationEnabled && showVerifyBanner && (
          <Alert
            severity="warning"
            onClose={() => setShowVerifyBanner(false)}
            sx={{ mb: 2 }}
            action={
              <Button
                size="small"
                color="inherit"
                onClick={() => void handleResendVerification()}
                disabled={isResendingVerification}
                sx={{ fontWeight: 800, whiteSpace: 'nowrap' }}
              >
                {isResendingVerification ? 'Sending…' : 'Resend link'}
              </Button>
            }
          >
            Verify your email — we sent a link to {loggedInEmail || 'your inbox'}. Verifying keeps your
            account recoverable and confirms your results.
          </Alert>
        )}
        <Outlet
          context={{ loggedInUser, loggedInRole, loggedInAccountId, loggedInTeam, loggedInSports: profileSports } satisfies AuthOutletContext}
        />
      </Container>

      <Box
        component="footer"
        sx={{
          borderTop: '1px solid rgba(159,176,201,0.14)',
          bgcolor: 'background.paper',
          pt: 2.5,
          // Keep the footer clear of the fixed mobile bottom navigation.
          pb: { xs: 'calc(96px + env(safe-area-inset-bottom))', sm: 2.5 },
          mt: 'auto',
        }}
      >
        <Container
          maxWidth="lg"
          sx={{
            px: { xs: 2, md: 3 },
            display: 'flex',
            flexDirection: { xs: 'column', sm: 'row' },
            justifyContent: 'center',
            alignItems: 'center',
            gap: { xs: 1.2, sm: 2 },
          }}
        >
          <Typography variant="body2" color="text.secondary" sx={{ textAlign: 'center' }}>
            © {currentYear} Nurevie. For Sports Updates.
          </Typography>

          <Stack
            component="nav"
            aria-label="Kambumbu on social media"
            direction="row"
            spacing={0.4}
            sx={{ alignItems: 'center' }}
          >
            {socialLinks.map((social) => (
              <IconButton
                key={social.label}
                component="a"
                href={social.href}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={`Kambumbu on ${social.label}`}
                size="small"
                sx={{
                  color: 'text.secondary',
                  transition: 'color 120ms ease, transform 120ms ease',
                  '&:hover': { color: 'primary.main', transform: 'translateY(-1px)' },
                }}
              >
                {social.icon === 'whatsapp' ? (
                  <WhatsAppIcon sx={{ fontSize: '1.2rem', color: '#25d366' }} />
                ) : social.icon === 'facebook' ? (
                  <FacebookIcon sx={{ fontSize: '1.15rem' }} />
                ) : social.icon === 'x' ? (
                  <XIcon sx={{ fontSize: '1.05rem' }} />
                ) : social.icon === 'instagram' ? (
                  <InstagramIcon sx={{ fontSize: '1.15rem' }} />
                ) : (
                  <TikTokIcon />
                )}
              </IconButton>
            ))}
          </Stack>
        </Container>
      </Box>

      <Dialog
        open={Boolean(rescheduleInviteId)}
        onClose={() => setRescheduleInviteId(null)}
        fullWidth
        maxWidth="xs"
      >
        <DialogTitle sx={{ fontSize: '0.95rem', fontWeight: 800 }}>Reschedule fixture</DialogTitle>
        <DialogContent>
          <Stack spacing={1.3} sx={{ mt: 0.5 }}>
            <TextField
              label="New date & time"
              type="datetime-local"
              size="small"
              value={rescheduleInviteKickoff}
              onChange={(event) => setRescheduleInviteKickoff(event.target.value)}
              slotProps={{
                inputLabel: { shrink: true },
                htmlInput: { min: toDateTimeInputValue(new Date()) },
              }}
            />
            <Typography sx={{ fontSize: '0.72rem', color: 'text.secondary' }}>
              Sending a new date keeps the fixture pending — confirm it once the time works for your team.
            </Typography>
            {rescheduleInviteError && (
              <Alert severity="error" sx={{ fontSize: '0.74rem', py: 0.3 }}>
                {rescheduleInviteError}
              </Alert>
            )}
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button size="small" onClick={() => setRescheduleInviteId(null)}>
            Cancel
          </Button>
          <Button
            size="small"
            variant="contained"
            onClick={() => void handleRescheduleInvite()}
            disabled={isReschedulingInvite}
          >
            {isReschedulingInvite ? 'Sending…' : 'Send new date'}
          </Button>
        </DialogActions>
      </Dialog>

      <Dialog
        open={Boolean(friendInviteLink)}
        onClose={() => {
          setFriendInviteLink(null)
          setFriendInviteCopied(false)
        }}
        fullWidth
        maxWidth="sm"
      >
        <DialogTitle sx={{ fontWeight: 800 }}>Invite a friend to Kambumbu</DialogTitle>
        <DialogContent>
          <Stack spacing={1.5}>
            <Typography variant="body2" color="text.secondary">
              Share this link with a friend. It opens a welcome page where they can create their Kambumbu account and
              join the community.
            </Typography>
            <TextField
              fullWidth
              size="small"
              value={friendInviteLink ?? ''}
              slotProps={{ htmlInput: { readOnly: true } }}
            />
            {friendInviteCopied && (
              <Typography variant="caption" color="primary.main">
                Link copied to your clipboard.
              </Typography>
            )}
            <Stack direction="row" spacing={1} sx={{ flexWrap: 'wrap', rowGap: 1 }}>
              <Button
                variant="contained"
                component="a"
                href={
                  friendInviteLink
                    ? `https://wa.me/?text=${encodeURIComponent(`Join me on Kambumbu: ${friendInviteLink}`)}`
                    : undefined
                }
                target="_blank"
                rel="noopener noreferrer"
                startIcon={<WhatsAppIcon sx={{ fontSize: '1.1rem' }} />}
              >
                Send to WhatsApp
              </Button>
              <Button
                variant="outlined"
                onClick={() => {
                  if (!friendInviteLink || !navigator.clipboard) {
                    return
                  }
                  void navigator.clipboard
                    .writeText(friendInviteLink)
                    .then(() => setFriendInviteCopied(true))
                    .catch(() => setFriendInviteCopied(false))
                }}
              >
                {friendInviteCopied ? 'Copied ✓' : 'Copy link'}
              </Button>
            </Stack>
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button
            onClick={() => {
              setFriendInviteLink(null)
              setFriendInviteCopied(false)
            }}
          >
            Done
          </Button>
        </DialogActions>
      </Dialog>
    </Box>
  )
}
