export type TeamLevel = 'Junior' | 'Amateur' | 'Semi-Pro'

export type TournamentStatus = 'upcoming' | 'registration open' | 'ongoing' | 'finished'

export type TournamentType = 'open' | 'closed'

export interface TournamentItem {
  id: string
  sport: string
  format: string
  name: string
  period: string
  startDate?: string
  endDate?: string
  venue: string
  status: TournamentStatus
  type?: TournamentType
  ownerTeam?: string
  registeredTeams: string[]
  maxTeams?: number
  entryFee?: number
  teamConfirmations?: Record<string, 'accepted' | 'declined'>
  /** Cash prize per finishing position (1 = winner). */
  prizes?: Array<{ position: number; amount: number; label?: string }>
  /** Organiser awards, either for a registered team or a registered player. */
  awards?: Array<{
    id: string
    title: string
    category: 'team' | 'player'
    team?: string
    player?: string
  }>
  /** Set automatically when a finished tournament is a year old. */
  archivedAt?: string
}

export interface TournamentPayment {
  id: string
  tournamentId: string
  team: string
  amount: number
  phone?: string
  status: 'pending' | 'paid' | 'failed'
  provider: string
  reference?: string
  receipt?: string
  notes?: string
  createdAt: string
  paidAt?: string | null
}

export interface MatchCommentReply {
  id: string
  text: string
  authorName: string
  likes: number
  likedByMe?: boolean
  createdAt: string
}

export interface MatchComment {
  id: string
  text: string
  authorName: string
  likes: number
  likedByMe?: boolean
  createdAt: string
  replies: MatchCommentReply[]
}

export interface MatchGoal {
  id: string
  team: string
  scorer: string
  assist?: string
}

export type MatchGoalInput = Omit<MatchGoal, 'id'>

export interface RescheduleRequest {
  id: string
  matchId: string
  requestedBy: string
  currentKickoff: string
  newKickoff: string
  reason?: string
  status: 'pending' | 'accepted' | 'declined'
  createdAt: string
}

export interface MatchEvent {
  id: string
  team: string
  type: 'goal' | 'yellow' | 'red' | 'sub'
  player: string
  assist?: string
  minute?: number
  note?: string
  createdAt: string
}

export interface LineupPlayer {
  id?: string
  name: string
  number?: number
  position?: string
}

export interface MatchLineup {
  team: string
  format: 7 | 11
  starters: LineupPlayer[]
  substitutes: LineupPlayer[]
  updatedAt?: string
  updatedBy?: string
}

export interface MatchAnnouncement {
  id: string
  homeTeam: string
  awayTeam: string
  venue: string
  kickoff: string
  durationMinutes?: number
  /** Pool-style friendlies are a race to this many racks, not a timed match. */
  raceTo?: number
  /** Volleyball/tennis-style matches are decided over this many sets. */
  sets?: number
  homeScore?: number
  awayScore?: number
  category: 'League' | 'Friendly' | 'Cup'
  sport:
    | 'Football'
    | 'Handball'
    | 'Volleyball'
    | 'Basketball'
    | 'Rugby'
    | 'Tennis'
    | 'Paddle Tennis'
    | 'Table Tennis'
    | 'Pool Table'
  createdByTeam?: string
  createdByAccountId?: string
  /** Registered referee assigned to the match, if any. */
  referee?: string
  likedByMe?: boolean
  ratedByMe?: boolean
  status: 'pending' | 'declined' | 'scheduled' | 'playing' | 'finished' | 'postponed'
  comments: MatchComment[]
  goals?: MatchGoal[]
  events?: MatchEvent[]
  /** Pre-match squad lists: 7-a-side or 11-a-side starters plus substitutes. */
  lineups?: MatchLineup[]
  tournamentId?: string
  round?: number
  engagement: {
    likes: number
    comments: number
    rating: number
    ratingCount: number
  }
}

export interface FriendlyRequest {
  id: string
  requesterAccountId: string
  requesterName: string
  requesterTeam: string
  recipientAccountId?: string
  recipientTeam: string
  /** 'player' for individual challenges, 'team' for club-to-club friendlies. */
  opponentType?: 'team' | 'player'
  contact: string
  preferredDate: string
  preferredTime: string
  location: string
  note: string
  sport?: string
  /** Shareable invite token when the opponent isn't registered yet. */
  inviteToken?: string
  /** Pool-style friendlies: race to this many racks instead of a timed match. */
  raceTo?: number
  referee?: string
  refereeAccountId?: string
  refereeStatus?: 'pending' | 'accepted' | 'declined'
  refereeRespondedAt?: string | null
  report?: {
    homeScore: number
    awayScore: number
    notes?: string
    createdAt: string
  } | null
  status: 'pending' | 'accepted' | 'declined'
  createdAt: string
  respondedAt?: string | null
}

export interface Player {
  id: string
  team: string
  name: string
  number?: number
  position?: string
  createdAt?: string
}

export interface RefereeSummary {
  id: string
  name: string
}

export interface NotificationItem {
  id: string
  accountId: string
  type:
    | 'friendly-request'
    | 'friendly-accepted'
    | 'friendly-declined'
    | 'match-score-reminder'
    | 'comment-reply'
    | 'referee-booking'
    | 'match-starting-soon'
    | 'match-starting'
    | 'match-result'
    | 'match-created'
    | 'match-updated'
    | 'match-accepted'
    | 'match-declined'
    | 'team-join-request'
    | 'team-join-decision'
  title: string
  message: string
  relatedFriendlyRequestId?: string
  relatedMatchId?: string
  relatedTournamentId?: string
  read: boolean
  createdAt: string
}

export interface CommunityComment {
  id: string
  author: string
  phoneNumber: string
  teamName: string
  message: string
  createdAt: string
}

export interface ResultReport {
  id: string
  homeTeam: string
  awayTeam: string
  homeScore: number
  awayScore: number
  venue: string
  playedOn: string
  reportedBy: string
  engagement: {
    likes: number
    comments: number
    rating: number
    ratingCount: number
  }
}

export interface TeamProfile {
  name: string
  manager: string
  county: string
  homeGround: string
  phone?: string
  level: TeamLevel
  bio: string
  logoUrl?: string
  ownerAccountId?: string
}

export interface TeamSummary {
  name: string
  logoUrl?: string
  manager?: string
  county?: string
  homeGround?: string
  phone?: string
  level?: TeamLevel
  bio?: string
  status?: 'active' | 'inactive'
  updatedAt?: string
}

export interface AdminAccount {
  id: string
  name: string
  team: string
  county?: string
  homeGround?: string
  role: string
  sport: string
  email: string
  createdAt?: string | null
}


export interface TeamJoinRequest {
  id: string
  teamName: string
  accountId: string
  accountName: string
  accountEmail: string
  requestedRole: 'player' | 'fan'
  status: 'pending' | 'approved' | 'declined'
  createdAt: string
  respondedAt?: string | null
}

export interface TeamMember {
  id: string
  name: string
  email: string
  role: string
  avatar?: string
}

export interface TeamInviteInfo {
  name: string
  manager: string
  county: string
  homeGround: string
  level: string
  bio: string
  logoUrl?: string
}

export interface TeamMemberInvite {
  id: string
  teamName: string
  name: string
  contact: string
  role: 'player' | 'fan' | string
  createdAt: string
}


export interface TournamentStandingRow {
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
}

export interface TournamentStats {
  totals: {
    scheduled: number
    played: number
    goals: number
    avgGoalsPerMatch: number
    biggestWin: {
      homeTeam: string
      awayTeam: string
      homeScore: number
      awayScore: number
      margin: number
      kickoff: string
    } | null
  }
  standings: TournamentStandingRow[]
  rounds: Array<{
    round: number
    scheduled: number
    played: number
    goals: number
    standings: TournamentStandingRow[]
  }>
  discipline: Array<{ team: string; yellow: number; red: number }>
  defence: Array<{ team: string; played: number; cleanSheets: number; goalsAgainst: number }>
  scorers: Array<{ player: string; team: string; goals: number }>
  assists: Array<{ player: string; team: string; assists: number }>
  mvp: { player: string; team: string; goals: number; assists: number } | null
  efficiency: number
}


export interface TournamentAwardOptions {
  teams: string[]
  players: Array<{ name: string; team: string }>
}

export interface TournamentPrize {
  position: number
  amount: number
  label?: string
}

export interface TournamentAward {
  id: string
  title: string
  category: 'team' | 'player'
  team?: string
  player?: string
}
