import React from 'react'
import './LoginScreen.css'

interface LoginScreenProps {
  onSignIn: () => void
  onSignInExternal: () => void
  isExiting?: boolean
}

const LoginScreen: React.FC<LoginScreenProps> = ({ onSignIn, onSignInExternal, isExiting = false }) => {
  return (
    <div className={`login-screen${isExiting ? ' login-screen--exiting' : ''}`}>
      {/* Animated gradient background */}
      <div className="login-screen__bg" />

      {/* Floating particles */}
      <div className="login-screen__particles">
        <div className="login-screen__particle login-screen__particle--1" />
        <div className="login-screen__particle login-screen__particle--2" />
        <div className="login-screen__particle login-screen__particle--3" />
        <div className="login-screen__particle login-screen__particle--4" />
        <div className="login-screen__particle login-screen__particle--5" />
      </div>

      {/* Main content card */}
      <div className="login-screen__content">
        {/* Logo */}
        <div className="login-screen__logo">
          <svg
            className="login-screen__moon"
            viewBox="0 0 100 100"
            fill="none"
            xmlns="http://www.w3.org/2000/svg"
          >
            {/* Soft ambient glow */}
            <circle cx="50" cy="50" r="46" fill="url(#loginMoonGlow)" opacity="0.15" />
            {/* Crescent moon — same geometry as tray icon, scaled to 100x100 */}
            <defs>
              <mask id="login-moon-mask">
                <rect width="100" height="100" fill="white" />
                <circle cx="62.5" cy="37.5" r="34.4" fill="black" />
              </mask>
              <linearGradient id="loginMoonGrad" x1="10" y1="10" x2="90" y2="90" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stopColor="#DDD6FE" />
                <stop offset="30%" stopColor="#C4B5FD" />
                <stop offset="60%" stopColor="#A78BFA" />
                <stop offset="85%" stopColor="#7B68EE" />
                <stop offset="100%" stopColor="#6C5CE7" />
              </linearGradient>
              <radialGradient id="loginMoonGlow" cx="50" cy="50" r="46" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stopColor="#A78BFA" stopOpacity="0.6" />
                <stop offset="60%" stopColor="#7B68EE" stopOpacity="0.2" />
                <stop offset="100%" stopColor="#7B68EE" stopOpacity="0" />
              </radialGradient>
            </defs>
            <circle cx="50" cy="50" r="40.6" fill="url(#loginMoonGrad)" mask="url(#login-moon-mask)" />
          </svg>
          <h1 className="login-screen__title">Luna Music</h1>
        </div>

        {/* Tagline */}
        <p className="login-screen__tagline">Premium YouTube Music Experience</p>

        {/* CTA Buttons */}
        <div className="login-screen__actions">
          <button className="login-screen__cta" onClick={onSignIn}>
            <svg className="login-screen__cta-icon" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
              <path d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.06 5.06 0 01-2.2 3.32v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.1z" fill="#4285F4"/>
              <path d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" fill="#34A853"/>
              <path d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" fill="#FBBC05"/>
              <path d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" fill="#EA4335"/>
            </svg>
            Sign in with Google
          </button>

          <button className="login-screen__cta-secondary" onClick={onSignInExternal}>
            <svg className="login-screen__cta-secondary-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M18 13v6a2 2 0 01-2 2H5a2 2 0 01-2-2V8a2 2 0 012-2h6" />
              <polyline points="15 3 21 3 21 9" />
              <line x1="10" y1="14" x2="21" y2="3" />
            </svg>
            Open in browser
          </button>
        </div>

        {/* Footer */}
        <p className="login-screen__footer">Powered by YouTube Music</p>
      </div>
    </div>
  )
}

export default LoginScreen
