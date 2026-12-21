import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';

const navState = vi.hoisted(() => ({
  pathname: '/dashboard',
  searchParams: new URLSearchParams(),
}));

vi.mock('next/navigation', () => ({
  usePathname: () => navState.pathname,
  useSearchParams: () => navState.searchParams,
}));

vi.mock('@/components/onboarding/OnboardingTour', () => ({
  OnboardingTour: () => <div data-testid="onboarding-tour" />,
}));

import { OnboardingTourGate } from '@/components/onboarding/OnboardingTourGate';

function renderAt(pathname: string, query = '') {
  navState.pathname = pathname;
  navState.searchParams = new URLSearchParams(query);
  return render(<OnboardingTourGate />);
}

describe('OnboardingTourGate', () => {
  beforeEach(() => {
    navState.pathname = '/dashboard';
    navState.searchParams = new URLSearchParams();
  });

  it('renders the tour on /dashboard without any query params', () => {
    renderAt('/dashboard');
    expect(screen.getByTestId('onboarding-tour')).toBeInTheDocument();
  });

  it('renders the tour on /dashboard when replaying with ?onboarding=1', () => {
    renderAt('/dashboard', 'onboarding=1');
    expect(screen.getByTestId('onboarding-tour')).toBeInTheDocument();
  });

  it.each([
    '/profile/connections',
    '/dashboard/uploads',
    '/dashboard/livestreams',
    '/dashboard/translation',
  ])('renders the tour on %s only when onboardingFlow is present', (pathname) => {
    const { unmount } = renderAt(pathname, 'onboardingFlow=true');
    expect(screen.getByTestId('onboarding-tour')).toBeInTheDocument();
    unmount();

    renderAt(pathname);
    expect(screen.queryByTestId('onboarding-tour')).not.toBeInTheDocument();
  });

  it.each(['/profile', '/dashboard/history', '/dashboard/livestreams/history', '/login'])(
    'does not render the tour on %s, even with onboardingFlow',
    (pathname) => {
      renderAt(pathname, 'onboardingFlow=true');
      expect(screen.queryByTestId('onboarding-tour')).not.toBeInTheDocument();
    }
  );
});
