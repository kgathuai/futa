import { Box } from '@mui/material'

interface LiveMatchBannerProps {
  /** Accessible description, e.g. "Kibera Rangers vs Kawangware United is live". */
  label?: string
  /** Rounds the top corners when the banner sits inside a card. */
  rounded?: boolean
}

/**
 * Red "live now" strip shown across a match card from kickoff until the match
 * ends. Status comes from the match clock (getMatchRuntimeStatus), so it
 * appears on its own when the scheduled start time arrives.
 */
export function LiveMatchBanner({ label = 'This match is live now', rounded = true }: LiveMatchBannerProps) {
  return (
    <Box
      role="status"
      aria-label={label}
      sx={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 0.7,
        px: 1,
        py: 0.45,
        bgcolor: '#ff4d4f',
        color: '#160507',
        fontSize: '0.64rem',
        fontWeight: 900,
        letterSpacing: '0.16em',
        textTransform: 'uppercase',
        lineHeight: 1.2,
        ...(rounded ? { borderTopLeftRadius: 'inherit', borderTopRightRadius: 'inherit' } : undefined),
      }}
    >
      <Box
        aria-hidden
        sx={{
          width: 6,
          height: 6,
          borderRadius: '50%',
          bgcolor: '#160507',
          flexShrink: 0,
          animation: 'kambumbu-live-dot 1.6s ease-in-out infinite',
          '@keyframes kambumbu-live-dot': {
            '0%, 100%': { opacity: 1, transform: 'scale(1)' },
            '50%': { opacity: 0.4, transform: 'scale(0.75)' },
          },
          '@media (prefers-reduced-motion: reduce)': { animation: 'none' },
        }}
      />
      Live now
    </Box>
  )
}
