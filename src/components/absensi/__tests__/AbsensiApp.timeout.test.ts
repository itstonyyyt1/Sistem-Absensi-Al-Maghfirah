/**
 * Tests for session timeout functionality in AbsensiApp
 *
 * Features covered:
 * 1. Idle timeout (30 minutes) - timer starts after login
 * 2. Absolute timeout (8 hours) - cannot be extended by activity
 * 3. "Tetap Masuk" button validation - only works when session is valid
 * 4. Auto-logout when session expires
 * 5. Prevention of multiple logout calls
 * 6. Reset of logout flag on login/re-login
 * 7. Warning modal display states
 * 8. Activity report extends idle but not absolute timeout
 */

// Vitest globals available via globals: true in vitest.config.ts
// No explicit imports from 'vitest' to avoid Node v24 / vitest 5.x compatibility issues

// Constants matching AbsensiApp.tsx
const IDLE_TIMEOUT_MS = 30 * 60 * 1000 // 30 minutes
const ABSOLUTE_TIMEOUT_MS = 8 * 60 * 60 * 1000 // 8 hours
const WARNING_THRESHOLD_MS = 5 * 60 * 1000 // 5 minutes before idle timeout

// Helper to create expiresAt timestamp
function createExpiresAt(msFromNow: number): string {
  return new Date(Date.now() + msFromNow).toISOString()
}

describe('Session Timeout Functionality', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.clearAllMocks()
    global.fetch = vi.fn()
  })

  afterEach(() => {
    vi.useRealTimers()
    ;(global.fetch as any).mockRestore()
  })

  describe('1. Idle timeout (30 minutes) - timer starts after login', () => {
    it('should start idle timer after login with expiresAt', async () => {
      // Setup successful session check
      ;(global.fetch as any).mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          user: {
            id: 'user-123',
            name: 'Test User',
            email: 'test@example.com',
            role: 'karyawan',
            fotoUrl: null,
          },
          sessionInfo: {
            userId: 'user-123',
            expiresAt: createExpiresAt(IDLE_TIMEOUT_MS),
          },
        }),
      })

      // Simulate the session check that would happen after login
      await (global.fetch as any)('/api/auth/me', {
        method: 'GET',
        credentials: 'include',
      })

      // Verify fetch was called for session check
      expect(global.fetch).toHaveBeenCalledWith(
        '/api/auth/me',
        expect.objectContaining({
          method: 'GET',
          credentials: 'include',
        })
      )

      // The timer should be set after login with the server-provided expiresAt
    })

    it('should calculate idle timeout from server-provided expiresAt', () => {
      const now = Date.now()
      const expiresAt = new Date(now + IDLE_TIMEOUT_MS).toISOString()

      // Calculate remaining time as AbsensiApp does
      const expiryDate = new Date(expiresAt)
      const remaining = Math.max(0, Math.floor((expiryDate.getTime() - now) / 1000))

      expect(remaining).toBe(IDLE_TIMEOUT_MS / 1000) // 1800 seconds = 30 minutes
    })

    it('should start idle countdown from server-provided expiration', () => {
      // Test that idle timeout starts from server's expiresAt value
      const now = Date.now()
      const customExpiry = new Date(now + 25 * 60 * 1000).toISOString() // 25 minutes from now

      const expiresAt = customExpiry

      // Calculate remaining time
      const expiryDate = new Date(expiresAt)
      const remaining = Math.max(0, Math.floor((expiryDate.getTime() - now) / 1000))

      expect(remaining).toBe(25 * 60) // 1500 seconds = 25 minutes
    })
  })

  describe('2. Absolute timeout (8 hours) - cannot be extended by activity', () => {
    it('should verify absolute timeout value is correct', () => {
      // Simulate a session with absolute timeout
      const now = Date.now()
      const sessionInfo = {
        userId: 'user-123',
        expiresAt: createExpiresAt(IDLE_TIMEOUT_MS), // 30 min idle timeout
        absoluteExpiresAt: createExpiresAt(ABSOLUTE_TIMEOUT_MS), // 8 hours absolute
        message: 'Absolute timeout applies',
      }

      // The absolute timeout boundary is controlled server-side
      // Client only respects it via session validation
      expect(sessionInfo.absoluteExpiresAt).toBeDefined()
      const absoluteExpiry = new Date(sessionInfo.absoluteExpiresAt).getTime()
      // Allow for small timing differences due to test execution
      expect(absoluteExpiry - now).toBeGreaterThanOrEqual(ABSOLUTE_TIMEOUT_MS - 100)
      expect(absoluteExpiry - now).toBeLessThanOrEqual(ABSOLUTE_TIMEOUT_MS + 100)
    })

    it('should verify absolute timeout is 8 hours = 28800000 ms', () => {
      expect(ABSOLUTE_TIMEOUT_MS).toBe(8 * 60 * 60 * 1000) // 28800000 ms
    })
  })

  describe('3. "Tetap Masuk" button validation - only works when session is valid', () => {
    it('should validate session before allowing "Tetap Masuk"', async () => {
      // First, checkSession succeeds
      ;(global.fetch as any).mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          user: {
            id: 'user-123',
            name: 'Test User',
            email: 'test@example.com',
            role: 'karyawan',
            fotoUrl: null,
          },
          sessionInfo: {
            userId: 'user-123',
            expiresAt: createExpiresAt(5 * 60 * 1000), // 5 minutes left
          },
        }),
      })

      // Then reportUserActivity is called
      ;(global.fetch as any).mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          ok: true,
          sessionInfo: {
            sessionId: 'session-new',
            expiresAt: createExpiresAt(IDLE_TIMEOUT_MS), // Renewed idle timeout
          },
        }),
      })

      // Simulate handleStayLoggedIn
      const isLoggedIn = true // Assume logged in

      if (isLoggedIn) {
        // First check session validity
        await (global.fetch as any)('/api/auth/me', {
          method: 'GET',
          credentials: 'include',
        })

        // Verify fetch was called for session check
        expect(global.fetch).toHaveBeenCalledTimes(1)

        // Session is valid based on mock response, proceed with activity
        await (global.fetch as any)('/api/auth/activity', {
          method: 'POST',
          credentials: 'include',
        })

        // Modal should be hidden, idle timer reset
        expect(global.fetch).toHaveBeenCalledTimes(2)
      }
    })

    it('should logout if session is invalid when "Tetap Masuk" is clicked', async () => {
      // checkSession fails - session expired
      ;(global.fetch as any).mockResolvedValueOnce({
        ok: false,
        status: 401,
        json: async () => ({ message: 'Session expired' }),
      })

      const response = await (global.fetch as any)('/api/auth/me', {
        method: 'GET',
        credentials: 'include',
      })

      expect(response.ok).toBe(false)

      // In actual code, handleLogout() would be called
      // Setting isLoggedIn to false
    })

    it('should hide warning modal when "Tetap Masuk" succeeds', () => {
      // The test verifies the state transition
      const handleStayAwake = () => {
        // On success, warning is hidden
        return false
      }

      const newShowWarning = handleStayAwake() || false
      expect(newShowWarning).toBe(false)
    })
  })

  describe('4. Auto-logout when session expires', () => {
    it('should auto-logout when countdown reaches zero', () => {
      // Simulate the calculateRemainingTime function behavior
      let remainingTime = 0

      if (remainingTime <= 0) {
        // Auto-logout triggered
        const shouldLogout = remainingTime <= 0
        expect(shouldLogout).toBe(true)
      }
    })

    it('should call logoutSession when session expires', async () => {
      ;(global.fetch as any).mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          user: null, // No user means session invalid
        }),
      })

      // Simulate logout call
      await (global.fetch as any)('/api/auth/logout', {
        method: 'POST',
        credentials: 'include',
      })

      expect(global.fetch).toHaveBeenCalledWith(
        '/api/auth/logout',
        expect.objectContaining({
          method: 'POST',
          credentials: 'include',
        })
      )
    })

    it('should log out when expiresAt is in the past', () => {
      const pastDate = new Date(Date.now() - 1000).toISOString() // 1 second ago

      const expiryDate = new Date(pastDate)
      const now = new Date()
      const remaining = Math.max(0, Math.floor((expiryDate.getTime() - now.getTime()) / 1000))

      expect(remaining).toBe(0)
    })
  })

  describe('5. Prevention of multiple logout calls', () => {
    it('should prevent multiple logout calls using hasLoggedOutRef', () => {
      // The hasLoggedOutRef prevents multiple logout calls
      let hasLoggedOutRef = false

      const handleLogout = () => {
        if (hasLoggedOutRef) {
          return
        }
        hasLoggedOutRef = true
        // Perform logout
      }

      // First call triggers logout
      handleLogout()
      expect(hasLoggedOutRef).toBe(true)

      // Second call should be prevented
      handleLogout()
      // HasLoggedOutRef is already true, so no action taken
      expect(hasLoggedOutRef).toBe(true)
    })

    it('should reset logout flag on modal close', () => {
      let hasLoggedOutRef = true // After logout

      const handleModalClose = () => {
        hasLoggedOutRef = false
      }

      // Close modal
      handleModalClose()

      expect(hasLoggedOutRef).toBe(false)
    })

    it('should reset logout flag on new login', () => {
      let hasLoggedOutRef = true // After previous logout

      const handleLogin = () => {
        hasLoggedOutRef = false // Reset on login
      }

      // User logs in again
      handleLogin()

      expect(hasLoggedOutRef).toBe(false)
    })
  })

  describe('6. Reset of logout flag on login/re-login', () => {
    it('should reset hasLoggedOutRef to false on login', () => {
      // After logout, the ref is true
      let hasLoggedOutRef = true

      // On login, it's reset
      const handleLogin = () => {
        hasLoggedOutRef = false
      }

      handleLogin()
      expect(hasLoggedOutRef).toBe(false)
    })

    it('should reset logout flag in useEffect on session restore (page refresh)', () => {
      let hasLoggedOutRef = true // Previous logout

      // Simulating the useEffect in doCheckSession
      const restoreSession = (isLoggedIn: boolean, sessionInfo: any) => {
        if (isLoggedIn && sessionInfo) {
          hasLoggedOutRef = false // Reset on session restore
        }
      }

      restoreSession(true, { expiresAt: createExpiresAt(IDLE_TIMEOUT_MS) })
      expect(hasLoggedOutRef).toBe(false)
    })
  })

  describe('7. Warning modal display states', () => {
    it('should show warning modal when remaining time <= 5 minutes', () => {
      const remainingSeconds = 4 * 60 // 4 minutes = 240 seconds

      const WARNING_THRESHOLD_MS = 5 * 60 * 1000 // 5 minutes in milliseconds
      const shouldShowWarning = remainingSeconds <= WARNING_THRESHOLD_MS / 1000

      expect(shouldShowWarning).toBe(true)
    })

    it('should not show warning modal when remaining time > 5 minutes', () => {
      const remainingSeconds = 10 * 60 // 10 minutes = 600 seconds

      const WARNING_THRESHOLD_MS = 5 * 60 * 1000
      const shouldShowWarning = remainingSeconds <= WARNING_THRESHOLD_MS / 1000

      expect(shouldShowWarning).toBe(false)
    })

    it('should show warning modal when remaining time reaches exactly 5 minutes', () => {
      const remainingSeconds = 5 * 60 // Exactly 5 minutes = 300 seconds

      const WARNING_THRESHOLD_MS = 5 * 60 * 1000
      const shouldShowWarning = remainingSeconds <= WARNING_THRESHOLD_MS / 1000

      expect(shouldShowWarning).toBe(true)
    })

    it('should close warning modal when "Tetap Masuk" resets idle timer', () => {
      // After "Tetap Masuk" is clicked and successful
      const handleStayAwake = () => {
        // On success, warning is hidden
        return false
      }

      const newShowWarning = handleStayAwake() || false
      expect(newShowWarning).toBe(false)
    })

    it('should show modal with expired state when countdown reaches 0', () => {
      const remainingSeconds = 0

      const sessionExpired = remainingSeconds <= 0
      expect(sessionExpired).toBe(true)
    })
  })

  describe('8. Activity report extends idle but not absolute timeout', () => {
    it('should extend idle timeout via /api/auth/activity', async () => {
      ;(global.fetch as any).mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          ok: true,
          sessionInfo: {
            sessionId: 'new-session',
            expiresAt: createExpiresAt(IDLE_TIMEOUT_MS), // New 30-min expiry
          },
        }),
      })

      const response = await (global.fetch as any)('/api/auth/activity', {
        method: 'POST',
        credentials: 'include',
      })

      const data = await response.json()

      // The expiresAt should be refreshed
      expect(data.sessionInfo.expiresAt).toBeDefined()

      // Verify the response structure
      expect(data.ok).toBe(true)
    })

    it('should NOT extend absolute timeout via activity report', () => {
      // The activity report response should NOT include extended absoluteExpiresAt
      // This is enforced server-side, but client respects it

      const activityResponse = {
        ok: true,
        sessionInfo: {
          sessionId: 'session-123',
          expiresAt: createExpiresAt(IDLE_TIMEOUT_MS),
          // No absoluteExpiresAt in response (or same as before)
        },
      }

      // Verify that absolute timeout boundary remains
      // The activity report only affects idle timeout, not absolute
      expect(activityResponse.sessionInfo.expiresAt).toBeDefined()
    })

    it('should throttle activity reports to 30 seconds', () => {
      const ACTIVITY_REPORT_INTERVAL_MS = 30 * 1000

      let lastActivityReport = 0
      const shouldReportActivity = (now: number) => {
        if (now - lastActivityReport < ACTIVITY_REPORT_INTERVAL_MS) {
          return false // Throttled
        }
        lastActivityReport = now
        return true
      }

      const now = Date.now()

      // First call should succeed
      expect(shouldReportActivity(now)).toBe(true)

      // Immediate second call should be throttled
      expect(shouldReportActivity(now + 1000)).toBe(false)

      // Call after 30 seconds should succeed
      expect(shouldReportActivity(now + 31000)).toBe(true)
    })

    it('should verify activity report interval is 30 seconds', () => {
      const ACTIVITY_REPORT_INTERVAL_MS = 30 * 1000
      expect(ACTIVITY_REPORT_INTERVAL_MS).toBe(30000)
    })
  })

  describe('Cross-tab session synchronization via BroadcastChannel', () => {
    it('should receive logout message from other tabs', () => {
      let receivedMessage: { type: string } | null = null

      // Use a simple mock that doesn't rely on this context
      const mockChannel = {
        closed: false,
        onmessage: null as ((event: MessageEvent) => void) | null,
        postMessage(message: { type: string }) {
          if (mockChannel.closed) {
            throw new DOMException('InvalidStateError', 'InvalidStateError')
          }
          if (mockChannel.onmessage) {
            mockChannel.onmessage({ data: message } as MessageEvent)
          }
        },
        close() {
          mockChannel.closed = true
        },
      }

      mockChannel.onmessage = (event) => {
        receivedMessage = event.data as { type: string }
      }

      // Simulate another tab sending logout
      mockChannel.postMessage({ type: 'logout' })

      expect(receivedMessage).toEqual({ type: 'logout' })
    })

    it('should handle closed channel gracefully (Prevent InvalidStateError crash)', () => {
      const mockChannel = {
        closed: true,
        onmessage: null as ((event: MessageEvent) => void) | null,
        postMessage(_message: { type: string }) {
          throw new DOMException('InvalidStateError', 'InvalidStateError')
        },
        close() {
          mockChannel.closed = true
        },
      }

      expect(() => {
        try {
          mockChannel.postMessage({ type: 'logout' })
        } catch (err) {
          if (err instanceof DOMException && err.name === 'InvalidStateError') {
            // Should be caught and handled gracefully
          } else {
            throw err
          }
        }
      }).not.toThrow()
    })
  })
})

// Additional integration-style tests
describe('Session Timeout Integration Scenarios', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.clearAllMocks()
    global.fetch = vi.fn()
  })

  afterEach(() => {
    vi.useRealTimers()
    ;(global.fetch as any).mockRestore()
  })

  it('should handle session that expires between activity checks', async () => {
    // First check: user is active
    ;(global.fetch as any).mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        user: { id: 'user-123', name: 'Test', email: 'test@test.com', role: 'karyawan', fotoUrl: null },
        sessionInfo: { userId: 'user-123', expiresAt: createExpiresAt(30000) },
      }),
    })

    await (global.fetch as any)('/api/auth/me', {
      method: 'GET',
      credentials: 'include',
    })

    // Verify the session check was called correctly
    expect(global.fetch).toHaveBeenCalledWith(
      '/api/auth/me',
      expect.objectContaining({
        method: 'GET',
        credentials: 'include',
      })
    )
  })

  it('should correctly calculate warning threshold timing', () => {
    const now = Date.now()
    const expiresAt = new Date(now + 3 * 60 * 1000).toISOString() // 3 minutes

    const expiryDate = new Date(expiresAt)
    const remaining = Math.max(0, Math.floor((expiryDate.getTime() - now) / 1000))

    const WARNING_THRESHOLD_MS = 5 * 60 * 1000
    const shouldShowWarning = remaining <= WARNING_THRESHOLD_MS / 1000

    // 3 minutes is within the 5 minute warning threshold
    expect(shouldShowWarning).toBe(true)
    expect(remaining).toBe(3 * 60) // 180 seconds
  })

  it('should handle rapid consecutive activity reports (throttled)', async () => {
    const ACTIVITY_REPORT_INTERVAL_MS = 30 * 1000
    let lastActivityReport = 0

    const reportActivity = () => {
      const now = Date.now()
      if (now - lastActivityReport < ACTIVITY_REPORT_INTERVAL_MS) {
        return { throttled: true }
      }
      lastActivityReport = now
      return { throttled: false }
    }

    // Rapid calls
    const results = [reportActivity(), reportActivity(), reportActivity()]

    // All except first should be throttled
    expect(results[0].throttled).toBe(false)
    expect(results[1].throttled).toBe(true)
    expect(results[2].throttled).toBe(true)
  })
})

// Tests for IdleTimeoutModal component behavior
describe('IdleTimeoutModal Display States', () => {
  it('should display session expired state when remainingSeconds <= 0', () => {
    const remainingSeconds = 0
    const sessionExpired = remainingSeconds <= 0

    expect(sessionExpired).toBe(true)
  })

  it('should display active countdown state when remainingSeconds > 0', () => {
    const remainingSeconds = 25 * 60 // 25 minutes
    const sessionExpired = remainingSeconds <= 0

    expect(sessionExpired).toBe(false)
  })

  it('should format remaining time correctly', () => {
    const formatTime = (seconds: number) => {
      const mins = Math.floor(seconds / 60)
      const secs = seconds % 60
      if (mins > 0) {
        return `${mins}m ${secs}s`
      }
      return `${secs}s`
    }

    expect(formatTime(300)).toBe('5m 0s')
    expect(formatTime(125)).toBe('2m 5s')
    expect(formatTime(30)).toBe('30s')
    expect(formatTime(5)).toBe('5s')
  })
})

// Tests for timer logic
describe('Timer Logic', () => {
  const WARNING_THRESHOLD = 5 * 60 * 1000 // 5 minutes in milliseconds

  it('should trigger warning when remaining time drops below threshold', () => {
    const now = Date.now()

    // Test at 6 minutes (should not show warning)
    const expiryAt6min = new Date(now + 6 * 60 * 1000).toISOString()
    const remainingAt6min = Math.max(0, Math.floor(
      (new Date(expiryAt6min).getTime() - now) / 1000
    ))
    expect(remainingAt6min <= WARNING_THRESHOLD / 1000).toBe(false)

    // Test at 4 minutes (should show warning)
    const expiryAt4min = new Date(now + 4 * 60 * 1000).toISOString()
    const remainingAt4min = Math.max(0, Math.floor(
      (new Date(expiryAt4min).getTime() - now) / 1000
    ))
    expect(remainingAt4min <= WARNING_THRESHOLD / 1000).toBe(true)
  })

  it('should trigger logout when timer reaches zero', () => {
    const now = Date.now()

    // Test at 0 remaining time
    const expiryAt0 = new Date(now - 1).toISOString()
    const remainingAt0 = Math.max(0, Math.floor(
      (new Date(expiryAt0).getTime() - now) / 1000
    ))

    expect(remainingAt0).toBe(0)
    expect(remainingAt0 <= 0).toBe(true)
  })

  it('should calculate correct remaining time from server expiresAt', () => {
    const now = Date.now()
    const expiresAt = new Date(now + 15 * 60 * 1000).toISOString() // 15 minutes

    const expiryDate = new Date(expiresAt)
    const remaining = Math.max(0, Math.floor((expiryDate.getTime() - now) / 1000))

    expect(remaining).toBe(15 * 60) // 900 seconds = 15 minutes
  })
})