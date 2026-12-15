import { useState } from 'react'
import { IconButton, InputAdornment, TextField, type TextFieldProps } from '@mui/material'
import VisibilityOutlinedIcon from '@mui/icons-material/VisibilityOutlined'
import VisibilityOffOutlinedIcon from '@mui/icons-material/VisibilityOffOutlined'

/**
 * Password input with a show/hide toggle so people can check what they typed.
 */
export function PasswordField(props: TextFieldProps) {
  const [visible, setVisible] = useState(false)
  const inputSlot =
    props.slotProps && typeof props.slotProps === 'object' && 'input' in props.slotProps
      ? (props.slotProps.input as Record<string, unknown> | undefined)
      : undefined

  return (
    <TextField
      {...props}
      type={visible ? 'text' : 'password'}
      slotProps={{
        ...props.slotProps,
        input: {
          ...inputSlot,
          endAdornment: (
            <InputAdornment position="end">
              <IconButton
                size="small"
                edge="end"
                tabIndex={-1}
                aria-label={visible ? 'Hide password' : 'Show password'}
                onClick={() => setVisible((value) => !value)}
                sx={{ mr: -0.5 }}
              >
                {visible ? (
                  <VisibilityOffOutlinedIcon sx={{ fontSize: '1.05rem' }} />
                ) : (
                  <VisibilityOutlinedIcon sx={{ fontSize: '1.05rem' }} />
                )}
              </IconButton>
            </InputAdornment>
          ),
        },
      }}
    />
  )
}
