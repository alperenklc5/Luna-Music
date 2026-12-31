import React, { useEffect, useState } from 'react'
import './Toast.css'

export interface ToastData {
  id: number
  message: string
  type: 'success' | 'error'
}

interface ToastProps {
  toasts: ToastData[]
}

const Toast: React.FC<ToastProps> = ({ toasts }) => {
  return (
    <div className="toast-container" role="log" aria-live="polite">
      {toasts.map((t) => (
        <div key={t.id} className={`toast toast--${t.type}`} role="alert">
          {t.message}
        </div>
      ))}
    </div>
  )
}

export default Toast
