import type { AdminAccount, FriendlyRequest, MatchGoalInput, NotificationItem, Player, RefereeSummary, RescheduleRequest, ResultReport, TeamInviteInfo, TeamJoinRequest, TeamMember, TeamMemberInvite, TeamProfile, TournamentAward, TournamentAwardOptions, TournamentItem, TournamentPayment, TournamentPrize, TournamentStats, TournamentStatus } from '../types'
import type { TeamSummary } from '../types'
import type { MatchAnnouncement } from '../types'

export interface AuthUser {
  id: string
  name: string
  team: string
  county?: string
  homeGround?: string
  role: string
  sport: string
  sports?: string[]
  email: string
  phone?: string
  avatar?: string
  emailVerified?: boolean
}

const AUTH_TOKEN_KEY = 'futa_auth_token'
const loadingListeners = new Set<(loading: boolean) => void>()
const apiBaseUrl = (typeof import.meta !== 'undefined' && import.meta.env.VITE_API_BASE_URL) || ''
let activeRequests = 0

const setRequestLoading = (loading: boolean) => {
  activeRequests += loading ? 1 : -1
  const isLoading = activeRequests > 0
  loadingListeners.forEach((listener) => listener(isLoading))
}

export const subscribeToApiLoading = (listener: (loading: boolean) => void) => {
  loadingListeners.add(listener)
  listener(activeRequests > 0)
  return () => {
    loadingListeners.delete(listener)
  }
}

type RequestMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'

interface RequestOptions {
  method?: RequestMethod
  body?: unknown
  token?: string | null
}

async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  let response: Response
  const url = path.startsWith('http') ? path : `${apiBaseUrl}${path}`

  try {
    setRequestLoading(true)
    response = await fetch(url, {
      method: options.method ?? 'GET',
      headers: {
        'Content-Type': 'application/json',
        ...(options.token ? { Authorization: `Bearer ${options.token}` } : {}),
      },
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    })
  } catch {
    setRequestLoading(false)
    throw new Error('Cannot reach the API. Ensure the backend server is running and reachable.')
  }
  setRequestLoading(false)

  if (response.status === 401) {
    const isAuthAttempt =
      path.includes('/api/auth/login') || path.includes('/api/auth/register')
    if (!isAuthAttempt && typeof window !== 'undefined') {
      window.localStorage.removeItem(AUTH_TOKEN_KEY)
      window.dispatchEvent(new Event('futa:unauthorized'))
    }
  }

  if (!response.ok) {
    const errorPayload = (await response.json().catch(() => null)) as { error?: string } | null
    if (errorPayload?.error) {
      throw new Error(errorPayload.error)
    }

    if (response.status === 502) {
      throw new Error('Request failed: 502. Backend is unavailable. Ensure MongoDB and the API server are running.')
    }

    throw new Error(`Request failed: ${response.status}`)
  }

  if (response.status === 204) {
    return undefined as T
  }

  return (await response.json()) as T
}

export const api = {
  getToken: () => localStorage.getItem(AUTH_TOKEN_KEY),
  setToken: (token: string) => localStorage.setItem(AUTH_TOKEN_KEY, token),
  clearToken: () => localStorage.removeItem(AUTH_TOKEN_KEY),
  getMatches: () => request<MatchAnnouncement[]>('/api/matches', { token: localStorage.getItem(AUTH_TOKEN_KEY) }),
  getMyMatches: (token: string) => request<MatchAnnouncement[]>('/api/matches/my', { token }),
  createMatch: (
    payload: {
      awayTeam: string
      venue: string
      kickoff: string
      durationMinutes: number
      /** Pool sports: the friendly is a race to this many racks. */
      raceTo?: number
      /** Volleyball/tennis-family matches: number of sets. */
      sets?: number
      category: 'League' | 'Friendly' | 'Cup'
      sport: MatchAnnouncement['sport']
      comment?: string
      referee?: string
      intraSquad?: boolean
    },
    token: string,
  ) =>
    request<MatchAnnouncement>('/api/matches', {
      method: 'POST',
      body: payload,
      token,
    }),
  getResults: () => request<ResultReport[]>('/api/results'),
  updateTournament: (
    tournamentId: string,
    payload: {
      name?: string
      venue?: string
      period?: string
      startDate?: string
      endDate?: string
      status?: TournamentStatus
      maxTeams?: number
      entryFee?: number
      type?: 'open' | 'closed'
    },
    token: string,
  ) =>
    request<TournamentItem>(`/api/tournaments/${encodeURIComponent(tournamentId)}`, {
      method: 'PATCH',
      body: payload,
      token,
    }),
  confirmTournamentAvailability: (tournamentId: string, status: 'accepted' | 'declined', token: string) =>
    request<{ teamConfirmations: Record<string, string> }>(
      `/api/tournaments/${encodeURIComponent(tournamentId)}/confirm`,
      { method: 'POST', body: { status }, token },
    ),
  getTournamentPayments: (tournamentId: string, token: string) =>
    request<{ payments: TournamentPayment[]; entryFee: number; mpesaConfigured: boolean }>(
      `/api/tournaments/${encodeURIComponent(tournamentId)}/payments`,
      { token },
    ),
  payTournamentEntry: (tournamentId: string, phone: string, token: string) =>
    request<{ payment: TournamentPayment | null; mpesa: { initiated: boolean; message?: string }; message?: string }>(
      `/api/tournaments/${encodeURIComponent(tournamentId)}/payments`,
      { method: 'POST', body: { phone }, token },
    ),
  confirmTournamentPayment: (paymentId: string, token: string, receipt?: string) =>
    request<{ payment: TournamentPayment }>(
      `/api/payments/${encodeURIComponent(paymentId)}/confirm`,
      { method: 'POST', body: { receipt }, token },
    ),
  getTournaments: () => request<TournamentItem[]>('/api/tournaments'),
  getTeam: (token: string | null = localStorage.getItem(AUTH_TOKEN_KEY)) =>
    request<TeamProfile | null>('/api/team', { token }),
  ensureTeamInvite: (token: string) =>
    request<{ token: string; teamName: string; path: string }>('/api/team/invite', {
      method: 'POST',
      token,
    }),
  getTeamInviteInfo: (inviteToken: string) =>
    request<{ team: TeamInviteInfo }>(`/api/teams/invite/${inviteToken}`),
  joinTeamWithInvite: (inviteToken: string, role: 'player' | 'fan', token: string) =>
    request<{ status: string; teamName?: string; request?: TeamJoinRequest }>(
      `/api/teams/invite/${inviteToken}/join`,
      { method: 'POST', body: { role }, token },
    ),
  getTeamJoinRequests: (token: string) =>
    request<{ requests: TeamJoinRequest[] }>('/api/team/join-requests', { token }),
  respondToTeamJoinRequest: (
    requestId: string,
    decision: 'approve' | 'decline',
    role: string,
    token: string,
  ) =>
    request<{ status: string }>(`/api/team/join-requests/${requestId}`, {
      method: 'POST',
      body: { decision, role },
      token,
    }),
  getTeamMembers: (token: string) =>
    request<{ members: TeamMember[] }>('/api/team/members', { token }),
  joinTeamAsMember: (
    inviteToken: string,
    payload: { name: string; contact: string; role: 'player' | 'fan' },
  ) =>
    request<{ invite?: TeamMemberInvite; teamName: string; linked?: boolean }>(`/api/teams/invite/${inviteToken}/member`, {
      method: 'POST',
      body: payload,
    }),
  getTeamInvitedMembers: (token: string) =>
    request<{ invites: TeamMemberInvite[] }>('/api/team/invited-members', { token }),
  removeTeamInvitedMember: (inviteId: string, token: string) =>
    request<void>(`/api/team/invited-members/${inviteId}`, { method: 'DELETE', token }),
  updateTeamMemberRole: (accountId: string, role: string, token: string) =>
    request<{ member: TeamMember }>(`/api/team/members/${accountId}`, {
      method: 'PATCH',
      body: { role },
      token,
    }),
  getTeams: (sport?: string) =>
    request<{ teams: TeamSummary[] }>(`/api/teams${sport ? `?sport=${encodeURIComponent(sport)}` : ''}`),
  getGrounds: () => request<{ grounds: string[] }>('/api/grounds'),
  getAuditLog: (token: string) =>
    request<Array<{ id: string; actorName: string; action: string; targetType: string; targetId: string; detail: string; createdAt: string }>>(
      '/api/admin/audit',
      { token },
    ),
  getContentReports: (token: string) =>
    request<Array<{ id: string; reporterName: string; matchId: string; commentId: string; reason: string; status: string; createdAt: string }>>(
      '/api/admin/reports',
      { token },
    ),
  resolveContentReport: (reportId: string, token: string) =>
    request<{ id: string; status: string }>(`/api/admin/reports/${encodeURIComponent(reportId)}/resolve`, {
      method: 'POST',
      token,
    }),
  submitReport: (payload: { matchId?: string; commentId?: string; reason: string }, token: string) =>
    request<{ id: string }>('/api/reports', { method: 'POST', body: payload, token }),
  adminAssignTeam: (
    accountId: string,
    payload: { role: string; team: string; county?: string; homeGround?: string },
    token: string,
  ) =>
    request<AdminAccount>(`/api/admin/accounts/${encodeURIComponent(accountId)}/team`, {
      method: 'PATCH',
      body: payload,
      token,
    }),
  adminCreateTeam: (
    payload: {
      name: string
      manager: string
      county: string
      homeGround: string
      level: string
      bio: string
      ownerEmail?: string
    },
    token: string,
  ) =>
    request<{ team: TeamProfile }>('/api/admin/teams', { method: 'POST', body: payload, token }),
  exportCsv: async (kind: 'accounts' | 'matches' | 'results' | 'payments', token: string) => {
    const response = await fetch(`/api/admin/export/${kind}.csv`, {
      headers: { Authorization: `Bearer ${token}` },
    })
    if (!response.ok) {
      throw new Error('Export failed.')
    }
    return response.blob()
  },
  getAdminAccounts: (token: string) => request<AdminAccount[]>('/api/admin/accounts', { token }),
  createAccount: (
    payload: {
      name: string
      team: string
      county: string
      homeGround: string
      role: string
      sport: string
      email: string
      password: string
    },
    token: string,
  ) =>
    request<AdminAccount>('/api/admin/accounts', {
      method: 'POST',
      body: payload,
      token,
    }),
  updateAccountRole: (accountId: string, role: string, token: string) =>
    request<AdminAccount>(`/api/admin/accounts/${accountId}/role`, {
      method: 'PATCH',
      body: { role },
      token,
    }),
  deleteAccount: (accountId: string, token: string) =>
    request<void>(`/api/admin/accounts/${accountId}`, {
      method: 'DELETE',
      token,
    }),
  getFriendlies: () => request<FriendlyRequest[]>('/api/friendlies'),
  getReferees: () => request<{ referees: RefereeSummary[] }>('/api/referees'),
  getSportStats: (sport: string, token: string) =>
    request<{ played: number; wins: number; draws: number; losses: number; next: { opponent: string; when: string; venue: string } | null }>(
      `/api/account/sport-stats?sport=${encodeURIComponent(sport)}`,
      { token },
    ),
  getPlayersBySport: (sport: string) =>
    request<{ players: Array<{ id: string; name: string; sport: string; avatar?: string }> }>(
      `/api/players?sport=${encodeURIComponent(sport)}`,
    ),
  getFollowedTeams: (token: string) => request<{ teams: string[] }>('/api/follows', { token }),
  followTeam: (team: string, token: string) =>
    request<{ team: string }>('/api/follows', { method: 'POST', body: { team }, token }),
  unfollowTeam: (team: string, token: string) =>
    request<void>(`/api/follows/${encodeURIComponent(team)}`, { method: 'DELETE', token }),
  getSquad: (team: string) =>
    request<{ squad: Player[] }>(`/api/squad?team=${encodeURIComponent(team)}`),
  addPlayer: (payload: { team: string; name: string; number?: number; position?: string }, token: string) =>
    request<{ player: Player }>('/api/squad', { method: 'POST', body: payload, token }),
  deletePlayer: (playerId: string, team: string, token: string) =>
    request<void>(`/api/squad/${encodeURIComponent(playerId)}?team=${encodeURIComponent(team)}`, {
      method: 'DELETE',
      token,
    }),
  getOpenRefereeGames: (token: string) =>
    request<{ friendlies: FriendlyRequest[]; matches: MatchAnnouncement[] }>('/api/referee/open', { token }),
  claimRefereeGame: (kind: 'friendly' | 'match', id: string, token: string) =>
    request<{ claimed: unknown }>('/api/referee/claim', {
      method: 'POST',
      body: { kind, id },
      token,
    }),
  getRefereeBookings: (token: string) =>
    request<FriendlyRequest[]>('/api/referee/bookings', { token }),
  respondToRefereeBooking: (bookingId: string, status: 'accepted' | 'declined', token: string) =>
    request<{ booking: FriendlyRequest }>(
      `/api/referee/bookings/${encodeURIComponent(bookingId)}/respond`,
      { method: 'POST', body: { status }, token },
    ),
  submitRefereeReport: (
    bookingId: string,
    payload: { homeScore: number; awayScore: number; notes?: string },
    token: string,
  ) =>
    request<{ booking: FriendlyRequest; result: ResultReport }>(
      `/api/referee/bookings/${encodeURIComponent(bookingId)}/report`,
      { method: 'POST', body: payload, token },
    ),
  getNotifications: (token: string) => request<NotificationItem[]>('/api/notifications', { token }),
  markNotificationRead: (notificationId: string, token: string) =>
    request<NotificationItem>(`/api/notifications/${notificationId}/read`, {
      method: 'POST',
      token,
    }),
  register: (payload: { name: string; contact: string; role: string; sport: string; password: string }) =>
    request<{ token: string; user: AuthUser; verificationEmailSent?: boolean; emailVerification?: boolean; joinedTeam?: string | null }>('/api/auth/register', {
      method: 'POST',
      body: payload,
    }),
  login: (payload: { email: string; password: string }) =>
    request<{ token: string; user: AuthUser }>('/api/auth/login', {
      method: 'POST',
      body: payload,
    }),
  forgotPassword: (email: string) =>
    request<{ message: string; deliveryConfigured: boolean }>('/api/auth/forgot-password', {
      method: 'POST',
      body: { email },
    }),
  resetPassword: (token: string, password: string) =>
    request<{ message: string }>('/api/auth/reset-password', {
      method: 'POST',
      body: { token, password },
    }),
  resendVerificationEmail: (email: string) =>
    request<{ message: string; deliveryConfigured?: boolean }>('/api/auth/resend-verification-email', {
      method: 'POST',
      body: { email },
    }),
  verifyEmail: (token: string) =>
    request<{ message: string }>('/api/auth/verify-email', {
      method: 'POST',
      body: { token },
    }),
  getPublicConfig: () =>
    request<{ emailVerification: boolean; emailDeliveryConfigured: boolean }>('/api/config'),
  resendVerification: (token: string) =>
    request<{ message: string }>('/api/auth/resend-verification', {
      method: 'POST',
      token,
    }),
  me: (token: string) =>
    request<{ user: AuthUser }>('/api/auth/me', {
      token,
    }),
  updateProfile: (
    payload: { team?: string; county?: string; homeGround?: string; avatar?: string; sports?: string[] },
    token: string,
  ) =>
    request<{ user: AuthUser }>('/api/auth/me', {
      method: 'PATCH',
      body: payload,
      token,
    }),
  logout: (token: string) =>
    request('/api/auth/logout', {
      method: 'POST',
      token,
    }),
  selectTeam: (teamName: string, token: string) =>
    request<{ team: { name: string; manager: string; county: string; homeGround: string; level: 'Junior' | 'Amateur' | 'Semi-Pro'; bio: string; logoUrl?: string; phone?: string } }>('/api/team/select', {
      method: 'POST',
      body: { teamName },
      token,
    }),
  saveMatchLineup: (
    matchId: string,
    payload: {
      team: string
      format: 7 | 11
      starters: Array<{ id?: string; name: string; number?: number; position?: string }>
      substitutes: Array<{ id?: string; name: string; number?: number; position?: string }>
    },
    token: string,
  ) =>
    request<MatchAnnouncement>(`/api/matches/${encodeURIComponent(matchId)}/lineup`, {
      method: 'PUT',
      body: payload,
      token,
    }),
  createTeam: (
    payload: {
      name: string
      manager?: string
      county: string
      homeGround: string
      phone?: string
      level?: 'Junior' | 'Amateur' | 'Semi-Pro'
      bio?: string
      logoUrl?: string
    },
    token: string,
  ) => request<{ team: { name: string; manager: string; county: string; homeGround: string; level: 'Junior' | 'Amateur' | 'Semi-Pro'; bio: string; logoUrl?: string } }>('/api/team', {
    method: 'POST',
    body: payload,
    token,
  }),
  createResult: (
    payload: {
      homeTeam: string
      awayTeam: string
      homeScore: number
      awayScore: number
      playedOn: string
      venue: string
      reportedBy: string
      engagement?: {
        likes: number
        comments: number
        rating: number
        ratingCount: number
      }
    },
    token?: string | null,
  ) =>
    request('/api/results', {
      method: 'POST',
      body: payload,
      token,
    }),
  createTournament: (
    payload: {
      sport: string
      format: string
      name: string
      period: string
      startDate?: string
      endDate?: string
      venue: string
      status: TournamentStatus
      type?: 'open' | 'closed'
      registeredTeams?: string[]
      maxTeams?: number
      entryFee?: number
    },
    token: string,
  ) =>
    request<TournamentItem>('/api/tournaments', {
      method: 'POST',
      body: payload,
      token,
    }),
  setTournamentTeams: (tournamentId: string, teams: string[], token: string) =>
    request<TournamentItem>(`/api/tournaments/${tournamentId}/teams`, {
      method: 'PATCH',
      body: { teams },
      token,
    }),
  registerTournamentTeam: (tournamentId: string, token: string) =>
    request<TournamentItem>(`/api/tournaments/${tournamentId}/register`, {
      method: 'POST',
      token,
    }),
  getTournamentAwardOptions: (tournamentId: string) =>
    request<TournamentAwardOptions>(`/api/tournaments/${encodeURIComponent(tournamentId)}/award-options`),
  saveTournamentPrizes: (tournamentId: string, prizes: TournamentPrize[], token: string) =>
    request<TournamentPrize[]>(`/api/tournaments/${encodeURIComponent(tournamentId)}/prizes`, {
      method: 'PATCH',
      body: { prizes },
      token,
    }),
  saveTournamentAwards: (tournamentId: string, awards: TournamentAward[], token: string) =>
    request<TournamentAward[]>(`/api/tournaments/${encodeURIComponent(tournamentId)}/awards`, {
      method: 'PATCH',
      body: { awards },
      token,
    }),
  getTournamentStats: (tournamentId: string) =>
    request<TournamentStats>(`/api/tournaments/${encodeURIComponent(tournamentId)}/stats`),
  getFixtures: (tournamentId: string) =>
    request<MatchAnnouncement[]>(`/api/tournaments/${tournamentId}/fixtures`, {
      token: localStorage.getItem(AUTH_TOKEN_KEY),
    }),
  generateFixtures: (tournamentId: string, token: string) =>
    request<MatchAnnouncement[]>(`/api/tournaments/${tournamentId}/generate-fixtures`, {
      method: 'POST',
      token,
    }),
  createFriendlyRequest: (
    payload: {
      teamName: string
      contact: string
      preferredDate: string
      preferredTime: string
      location: string
      note: string
      sport?: string
      raceTo?: number
      referee?: string
      opponentType?: 'team' | 'player'
    },
    token?: string | null,
  ) =>
    request<FriendlyRequest & { invitePath?: string }>('/api/friendlies', {
      method: 'POST',
      body: payload,
      token,
    }),
  getFriendlyInvite: (inviteToken: string) =>
    request<FriendlyRequest>(`/api/friendlies/invite/${encodeURIComponent(inviteToken)}`),
  claimFriendlyInvite: (inviteToken: string, token: string) =>
    request<{ request: FriendlyRequest; match: MatchAnnouncement }>(
      `/api/friendlies/invite/${encodeURIComponent(inviteToken)}/claim`,
      { method: 'POST', token },
    ),
  acceptFriendlyRequest: (requestId: string, token: string) =>
    request(`/api/friendlies/${requestId}/accept`, {
      method: 'POST',
      token,
    }),
  declineFriendlyRequest: (requestId: string, token: string) =>
    request(`/api/friendlies/${requestId}/decline`, {
      method: 'POST',
      token,
    }),
  updateFriendlyRequestStatus: (requestId: string, status: 'pending' | 'accepted' | 'declined', token: string) =>
    request(`/api/friendlies/${requestId}/status`, {
      method: 'PATCH',
      body: { status },
      token,
    }),
  updateMatchKickoff: (matchId: string, kickoff: string, token: string) =>
    request<MatchAnnouncement>(`/api/matches/${matchId}/kickoff`, {
      method: 'PATCH',
      body: { kickoff },
      token,
    }),
  requestReschedule: (matchId: string, payload: { newKickoff: string; reason?: string }, token: string) =>
    request<RescheduleRequest>(`/api/matches/${encodeURIComponent(matchId)}/reschedule`, {
      method: 'POST',
      body: payload,
      token,
    }),
  getReschedule: (matchId: string) =>
    request<{ request: RescheduleRequest | null }>(
      `/api/matches/${encodeURIComponent(matchId)}/reschedule`,
    ),
  respondReschedule: (requestId: string, accept: boolean, token: string) =>
    request<{ request: RescheduleRequest }>(
      `/api/reschedules/${encodeURIComponent(requestId)}/respond`,
      { method: 'POST', body: { accept }, token },
    ),
  addMatchEvent: (
    matchId: string,
    payload: { type: 'goal' | 'yellow' | 'red' | 'sub'; player: string; assist?: string; minute?: number; note?: string },
    token: string,
  ) =>
    request<MatchAnnouncement>(`/api/matches/${encodeURIComponent(matchId)}/events`, {
      method: 'POST',
      body: payload,
      token,
    }),
  deleteMatchEvent: (matchId: string, eventId: string, token: string) =>
    request<MatchAnnouncement>(
      `/api/matches/${encodeURIComponent(matchId)}/events/${encodeURIComponent(eventId)}`,
      { method: 'DELETE', token },
    ),
  updateMatchDetails: (
    matchId: string,
    payload: {
      kickoff?: string
      venue?: string
      durationMinutes?: number
      raceTo?: number
      sets?: number
      referee?: string
      status?: string
    },
    token: string,
  ) =>
    request<MatchAnnouncement>(`/api/matches/${encodeURIComponent(matchId)}`, {
      method: 'PATCH',
      body: payload,
      token,
    }),
  respondToMatchInvite: (matchId: string, decision: 'accept' | 'decline', token: string) =>
    request<MatchAnnouncement>(`/api/matches/${encodeURIComponent(matchId)}/respond`, {
      method: 'POST',
      body: { decision },
      token,
    }),
  updateMatchScore: (
    matchId: string,
    homeScore: number,
    awayScore: number,
    goals: MatchGoalInput[],
    token: string,
  ) =>
    request<MatchAnnouncement>(`/api/matches/${matchId}/score`, {
      method: 'PATCH',
      body: { homeScore, awayScore, goals },
      token,
    }),
  likeMatch: (matchId: string, token: string) =>
    request<MatchAnnouncement>(`/api/matches/${matchId}/like`, {
      method: 'POST',
      token,
    }),
  unlikeMatch: (matchId: string, token: string) =>
    request<MatchAnnouncement>(`/api/matches/${matchId}/like`, {
      method: 'DELETE',
      token,
    }),
  commentOnMatch: (matchId: string, comment: string, token: string) =>
    request<MatchAnnouncement>(`/api/matches/${matchId}/comment`, {
      method: 'POST',
      body: { comment },
      token,
    }),
  likeMatchComment: (matchId: string, commentId: string, token: string) =>
    request<MatchAnnouncement>(`/api/matches/${matchId}/comments/${commentId}/like`, {
      method: 'POST',
      token,
    }),
  unlikeMatchComment: (matchId: string, commentId: string, token: string) =>
    request<MatchAnnouncement>(`/api/matches/${matchId}/comments/${commentId}/like`, {
      method: 'DELETE',
      token,
    }),
  replyToMatchComment: (matchId: string, commentId: string, comment: string, token: string) =>
    request<MatchAnnouncement>(`/api/matches/${matchId}/comments/${commentId}/reply`, {
      method: 'POST',
      body: { comment },
      token,
    }),
  rateMatch: (matchId: string, rating: number, token: string) =>
    request<MatchAnnouncement>(`/api/matches/${matchId}/rate`, {
      method: 'POST',
      body: { rating },
      token,
    }),
  deleteMatch: (matchId: string, token: string) =>
    request(`/api/matches/${matchId}`, {
      method: 'DELETE',
      token,
    }),
}
