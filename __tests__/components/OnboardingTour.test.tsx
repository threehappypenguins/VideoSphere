import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';

const markCompletedMock = vi.hoisted(() => vi.fn());
const toastErrorMock = vi.hoisted(() => vi.fn());
const cleanupDraftMock = vi.hoisted(() => vi.fn());

/**
 * Shared mutable navigation state. router.push() updates it synchronously and
 * triggers React state setters so usePathname() re-renders the component with
 * the new path — exactly like real Next.js navigation.
 */
const mockNav = vi.hoisted(() => ({
  pathname: '/dashboard',
  searchParams: new URLSearchParams(),
  pathnameSetters: new Set<React.Dispatch<React.SetStateAction<string>>>(),
  /** Every pathname navigated to, in order. */
  history: [] as string[],
  navigate(url: string) {
    const parsed = new URL(url, 'http://localhost');
    this.history.push(parsed.pathname);
    this.pathname = parsed.pathname;
    this.searchParams = parsed.searchParams;
    this.pathnameSetters.forEach((fn) => fn(parsed.pathname));
  },
}));

vi.mock('next/navigation', () => ({
  usePathname: () => {
    const [path, setPath] = React.useState(mockNav.pathname);
    React.useEffect(() => {
      mockNav.pathnameSetters.add(setPath);
      return () => {
        mockNav.pathnameSetters.delete(setPath);
      };
    }, []);
    return path;
  },
  useRouter: () => ({
    push: vi.fn((url: string) => mockNav.navigate(url)),
    replace: vi.fn((url: string) => mockNav.navigate(url)),
  }),
  useSearchParams: () => mockNav.searchParams,
}));

vi.mock('@/components/onboarding/useOnboardingState', () => ({
  useOnboardingState: () => ({
    isReady: true,
    shouldAutoRun: true,
    markCompleted: markCompletedMock,
  }),
}));

vi.mock('@/components/onboarding/OnboardingContext', () => ({
  useOnboardingContext: () => ({
    onboardingDraftId: null,
    setOnboardingDraftId: vi.fn(),
    cleanupOnboardingDraft: cleanupDraftMock,
  }),
}));

vi.mock('sonner', () => ({
  toast: {
    error: toastErrorMock,
  },
}));

vi.mock('react-joyride', () => {
  return {
    ACTIONS: { PREV: 'prev', CLOSE: 'close' },
    EVENTS: { STEP_AFTER: 'step:after', TARGET_NOT_FOUND: 'error:target_not_found' },
    ORIGIN: { KEYBOARD: 'keyboard' },
    STATUS: { FINISHED: 'finished', SKIPPED: 'skipped' },
    Joyride: ({
      onEvent,
      run,
      stepIndex = 0,
    }: {
      onEvent?: (data: any) => void;
      run?: boolean;
      stepIndex?: number;
    }) => (
      <div>
        <p data-testid="joyride-run-state">{String(Boolean(run))}</p>
        <p data-testid="joyride-step-index">{stepIndex}</p>
        <button
          type="button"
          onClick={() =>
            onEvent?.({
              action: 'skip',
              index: stepIndex,
              origin: null,
              status: 'skipped',
              type: 'tour:status',
            })
          }
        >
          Dismiss Tour
        </button>
        <button
          type="button"
          onClick={() =>
            onEvent?.({
              action: 'next',
              index: stepIndex,
              origin: null,
              status: 'running',
              type: 'step:after',
            })
          }
        >
          Advance Step
        </button>
        <button
          type="button"
          onClick={() =>
            onEvent?.({
              action: 'next',
              index: stepIndex,
              origin: null,
              status: 'running',
              type: 'error:target_not_found',
            })
          }
        >
          Missing Target
        </button>
      </div>
    ),
  };
});

import { OnboardingTour } from '@/components/onboarding/OnboardingTour';

describe('OnboardingTour', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    // Reset navigation state between tests so each starts from /dashboard.
    mockNav.pathname = '/dashboard';
    mockNav.searchParams = new URLSearchParams();
    mockNav.pathnameSetters.clear();
    mockNav.history = [];
    cleanupDraftMock.mockResolvedValue(undefined);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('starts the tour and marks onboarding complete when dismissed', async () => {
    render(<OnboardingTour />);

    await waitFor(() => {
      expect(screen.getByTestId('joyride-run-state')).toHaveTextContent('true');
    });

    fireEvent.click(screen.getByRole('button', { name: 'Dismiss Tour' }));

    await waitFor(() => {
      expect(markCompletedMock).toHaveBeenCalledTimes(1);
    });
  });

  it('does not mark onboarding complete when a draft step target is missing', async () => {
    render(<OnboardingTour />);

    await waitFor(() => {
      expect(screen.getByTestId('joyride-run-state')).toHaveTextContent('true');
    });

    // Move from dashboard-overview to a draft/modal wait step first.
    for (let i = 0; i < 5; i += 1) {
      fireEvent.click(screen.getByRole('button', { name: 'Advance Step' }));
    }

    fireEvent.click(screen.getByRole('button', { name: 'Missing Target' }));

    await waitFor(() => {
      expect(markCompletedMock).toHaveBeenCalledTimes(0);
    });
  });

  it('does not skip create-draft-button when its target is missing', async () => {
    render(<OnboardingTour />);

    await waitFor(() => {
      expect(screen.getByTestId('joyride-run-state')).toHaveTextContent('true');
    });

    // Advance to create-draft-button (index 4).
    for (let i = 0; i < 4; i += 1) {
      fireEvent.click(screen.getByRole('button', { name: 'Advance Step' }));
    }

    expect(screen.getByTestId('joyride-step-index')).toHaveTextContent('4');

    fireEvent.click(screen.getByRole('button', { name: 'Missing Target' }));

    await waitFor(() => {
      expect(screen.getByTestId('joyride-step-index')).toHaveTextContent('4');
    });
  });

  it('continues from the draft steps to livestreams and translation before completing', async () => {
    render(<OnboardingTour />);

    await waitFor(() => {
      expect(screen.getByTestId('joyride-run-state')).toHaveTextContent('true');
    });

    // Advance through dashboard, connections, uploads and draft steps to draft-save (index 8).
    for (let i = 0; i < 8; i += 1) {
      fireEvent.click(screen.getByRole('button', { name: 'Advance Step' }));
    }
    expect(screen.getByTestId('joyride-step-index')).toHaveTextContent('8');
    expect(mockNav.pathname).toBe('/dashboard/uploads');

    // Leaving the draft step navigates to livestreams instead of finishing the tour.
    fireEvent.click(screen.getByRole('button', { name: 'Advance Step' }));
    await waitFor(() => {
      expect(mockNav.pathname).toBe('/dashboard/livestreams');
    });
    expect(mockNav.searchParams.get('onboardingFlow')).toBe('true');
    await waitFor(() => {
      expect(screen.getByTestId('joyride-step-index')).toHaveTextContent('9');
    });
    expect(screen.getByTestId('joyride-run-state')).toHaveTextContent('true');

    // livestreams-new-button -> translation-nav-link (same page).
    fireEvent.click(screen.getByRole('button', { name: 'Advance Step' }));
    expect(screen.getByTestId('joyride-step-index')).toHaveTextContent('10');

    // translation-nav-link -> translation page, then translation-overview.
    fireEvent.click(screen.getByRole('button', { name: 'Advance Step' }));
    expect(mockNav.pathname).toBe('/dashboard/translation');
    await waitFor(() => {
      expect(screen.getByTestId('joyride-step-index')).toHaveTextContent('11');
    });
    expect(markCompletedMock).not.toHaveBeenCalled();

    // Finishing the last step completes onboarding.
    markCompletedMock.mockResolvedValue(true);
    fireEvent.click(screen.getByRole('button', { name: 'Advance Step' }));
    await waitFor(() => {
      expect(markCompletedMock).toHaveBeenCalledTimes(1);
    });
  });

  it('does not navigate to livestreams when the tour is skipped during draft cleanup', async () => {
    // Both the draft-step exit and the completion path call cleanup; keep every resolver.
    const cleanupResolvers: Array<() => void> = [];
    cleanupDraftMock.mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          cleanupResolvers.push(resolve);
        })
    );
    markCompletedMock.mockResolvedValue(true);

    render(<OnboardingTour />);

    await waitFor(() => {
      expect(screen.getByTestId('joyride-run-state')).toHaveTextContent('true');
    });

    // Advance to draft-save (index 8), then leave it while the cleanup request is pending.
    for (let i = 0; i < 8; i += 1) {
      fireEvent.click(screen.getByRole('button', { name: 'Advance Step' }));
    }
    fireEvent.click(screen.getByRole('button', { name: 'Advance Step' }));
    expect(cleanupDraftMock).toHaveBeenCalledTimes(1);

    // Skipping before the cleanup request settles completes the tour.
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss Tour' }));
    await waitFor(() => {
      expect(markCompletedMock).toHaveBeenCalledTimes(1);
    });

    await waitFor(() => {
      expect(cleanupDraftMock).toHaveBeenCalledTimes(2);
    });
    await act(async () => {
      cleanupResolvers.forEach((resolve) => resolve());
    });

    await waitFor(() => {
      expect(mockNav.pathname).toBe('/dashboard');
    });
    expect(mockNav.history).not.toContain('/dashboard/livestreams');
  });

  it('still navigates to livestreams when saving completion fails during draft cleanup', async () => {
    const cleanupResolvers: Array<() => void> = [];
    cleanupDraftMock.mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          cleanupResolvers.push(resolve);
        })
    );
    markCompletedMock.mockResolvedValue(false);

    render(<OnboardingTour />);

    await waitFor(() => {
      expect(screen.getByTestId('joyride-run-state')).toHaveTextContent('true');
    });

    // Advance to draft-save (index 8), then leave it while the cleanup request is pending.
    for (let i = 0; i < 8; i += 1) {
      fireEvent.click(screen.getByRole('button', { name: 'Advance Step' }));
    }
    fireEvent.click(screen.getByRole('button', { name: 'Advance Step' }));
    expect(cleanupDraftMock).toHaveBeenCalledTimes(1);

    // Skipping fails to persist completion, so the tour is not actually finished.
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss Tour' }));
    await waitFor(() => {
      expect(toastErrorMock).toHaveBeenCalledTimes(1);
    });

    await act(async () => {
      cleanupResolvers.forEach((resolve) => resolve());
    });

    // The pending draft-step exit must not be cancelled by the failed completion.
    await waitFor(() => {
      expect(mockNav.pathname).toBe('/dashboard/livestreams');
    });
  });

  describe('draft cleanup finishing before the completion save settles', () => {
    let resolveDraftCleanup: () => void;
    let resolveCompletionSave: (persisted: boolean) => void;

    /** Advances to draft-save, leaves it, then skips the tour while both requests are pending. */
    async function skipWhileCleanupAndSavePending() {
      // Only the draft-step exit's cleanup is held open; the completion path's cleanup resolves.
      cleanupDraftMock
        .mockImplementationOnce(
          () =>
            new Promise<void>((resolve) => {
              resolveDraftCleanup = resolve;
            })
        )
        .mockResolvedValue(undefined);
      markCompletedMock.mockImplementation(
        () =>
          new Promise<boolean>((resolve) => {
            resolveCompletionSave = resolve;
          })
      );

      render(<OnboardingTour />);
      await waitFor(() => {
        expect(screen.getByTestId('joyride-run-state')).toHaveTextContent('true');
      });

      for (let i = 0; i < 8; i += 1) {
        fireEvent.click(screen.getByRole('button', { name: 'Advance Step' }));
      }
      fireEvent.click(screen.getByRole('button', { name: 'Advance Step' }));
      expect(cleanupDraftMock).toHaveBeenCalledTimes(1);

      fireEvent.click(screen.getByRole('button', { name: 'Dismiss Tour' }));
      await waitFor(() => {
        expect(markCompletedMock).toHaveBeenCalledTimes(1);
      });

      // The draft cleanup finishes first, while the completion save is still in flight.
      await act(async () => {
        resolveDraftCleanup();
      });
    }

    it('waits for the save instead of navigating to livestreams, then lets completion win', async () => {
      await skipWhileCleanupAndSavePending();
      expect(mockNav.history).not.toContain('/dashboard/livestreams');

      await act(async () => {
        resolveCompletionSave(true);
      });

      await waitFor(() => {
        expect(mockNav.pathname).toBe('/dashboard');
      });
      expect(mockNav.history).not.toContain('/dashboard/livestreams');
    });

    it('navigates to livestreams once the save is known to have failed', async () => {
      await skipWhileCleanupAndSavePending();
      expect(mockNav.history).not.toContain('/dashboard/livestreams');

      await act(async () => {
        resolveCompletionSave(false);
      });

      await waitFor(() => {
        expect(mockNav.pathname).toBe('/dashboard/livestreams');
      });
      expect(toastErrorMock).toHaveBeenCalledTimes(1);
    });
  });

  it('advances from translation-nav-link when already on the translation page', async () => {
    render(<OnboardingTour />);

    await waitFor(() => {
      expect(screen.getByTestId('joyride-run-state')).toHaveTextContent('true');
    });

    // Reach translation-nav-link (index 10) via the normal flow.
    for (let i = 0; i < 9; i += 1) {
      fireEvent.click(screen.getByRole('button', { name: 'Advance Step' }));
    }
    await waitFor(() => {
      expect(screen.getByTestId('joyride-step-index')).toHaveTextContent('9');
    });
    fireEvent.click(screen.getByRole('button', { name: 'Advance Step' }));
    expect(screen.getByTestId('joyride-step-index')).toHaveTextContent('10');

    // Simulate being on the translation page already (no pathname change will follow).
    act(() => {
      mockNav.navigate('/dashboard/translation?onboardingFlow=true');
    });
    mockNav.history = [];

    fireEvent.click(screen.getByRole('button', { name: 'Advance Step' }));
    await waitFor(() => {
      expect(screen.getByTestId('joyride-step-index')).toHaveTextContent('11');
    });
    expect(mockNav.history).toEqual([]);
  });

  it('recovers from missing target by advancing after timeout', async () => {
    render(<OnboardingTour />);

    await waitFor(() => {
      expect(screen.getByTestId('joyride-run-state')).toHaveTextContent('true');
    });

    // Advance to create-draft-button (index 4).
    for (let i = 0; i < 4; i += 1) {
      fireEvent.click(screen.getByRole('button', { name: 'Advance Step' }));
    }

    expect(screen.getByTestId('joyride-step-index')).toHaveTextContent('4');

    vi.useFakeTimers();
    // create-draft-button uses the default wait retries (10); the fallback timer
    // starts only after retries are exhausted.
    for (let i = 0; i < 11; i += 1) {
      fireEvent.click(screen.getByRole('button', { name: 'Missing Target' }));
    }

    await act(async () => {
      vi.advanceTimersByTime(8000);
    });

    expect(screen.getByTestId('joyride-step-index')).toHaveTextContent('5');
  });
});
