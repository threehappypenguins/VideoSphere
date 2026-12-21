import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';

vi.mock('sonner', () => ({
  toast: { error: vi.fn(), success: vi.fn() },
}));

import { TranslationConfigClient } from '@/components/translation/TranslationConfigClient';

const TOUR_SELECTOR = '[data-tour="translation-overview"]';

describe('TranslationConfigClient onboarding target', () => {
  let resolveChannelRequest: (response: Response) => void;
  const fetchMock = vi.fn();

  beforeEach(() => {
    fetchMock.mockReset();
    fetchMock.mockImplementation((input: RequestInfo | URL) => {
      if (String(input).includes('/api/translation/channel')) {
        return new Promise<Response>((resolve) => {
          resolveChannelRequest = resolve;
        });
      }
      return Promise.resolve(new Response('{}', { status: 404 }));
    });
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('renders the tour target header while the channel request is still pending', () => {
    render(<TranslationConfigClient />);

    const header = document.querySelector(TOUR_SELECTOR);
    expect(header).not.toBeNull();
    expect(
      screen.getByRole('heading', { level: 1, name: 'Live audio translation' })
    ).toBeInTheDocument();
    expect(screen.getByText('Loading translation settings…')).toBeInTheDocument();
  });

  it('keeps the same header element once the channel request resolves', async () => {
    render(<TranslationConfigClient />);

    const headerWhileLoading = document.querySelector(TOUR_SELECTOR);
    expect(headerWhileLoading).not.toBeNull();

    resolveChannelRequest(new Response('{}', { status: 404 }));

    await waitFor(() => {
      expect(screen.queryByText('Loading translation settings…')).not.toBeInTheDocument();
    });

    expect(screen.getByText('Translation not configured')).toBeInTheDocument();
    // Same DOM node: Joyride keeps a reference to the target, so it must not be replaced.
    expect(document.querySelector(TOUR_SELECTOR)).toBe(headerWhileLoading);
    expect(document.querySelectorAll(TOUR_SELECTOR)).toHaveLength(1);
  });
});
