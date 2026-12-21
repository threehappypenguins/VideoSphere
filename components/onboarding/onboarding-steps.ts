import type { Step } from 'react-joyride';

/**
 * Defines onboarding steps.
 */
export const onboardingSteps: Step[] = [
  {
    id: 'dashboard-overview',
    target: '[data-tour="dashboard-overview"]',
    skipBeacon: true,
    placement: 'auto',
    title: 'Welcome to VideoSphere',
    content:
      "VideoSphere helps you create drafts and distribute videos to multiple platforms at once. Let's walk through the main flow.",
  },
  {
    id: 'connected-accounts-link',
    target: '[data-tour="connected-accounts-link"]',
    skipBeacon: true,
    placement: 'auto',
    scrollOffset: 80,
    title: 'Connect Your Accounts',
    content:
      "Before uploading, you'll need to connect your YouTube, Vimeo, and other accounts. Let's visit that page now.",
  },
  {
    id: 'first-connect-button',
    target: '[data-tour="first-connect-button"]',
    skipBeacon: true,
    placement: 'bottom',
    scrollOffset: 80,
    title: 'Connect a Platform',
    content:
      'Click Connect to authorise VideoSphere to publish on your behalf. You can always add more platforms later from your profile.',
  },
  {
    id: 'uploads-nav-link',
    // NOTE: The actual target is overridden in OnboardingTour.tsx with a
    // visibility-checking function so the correct element is picked on both
    // desktop (sidebar) and mobile (tab bar). The string here is a fallback.
    target: '[data-tour="uploads-nav-link-desktop"], [data-tour="uploads-nav-link-mobile"]',
    skipBeacon: true,
    placement: 'auto',
    scrollOffset: 80,
    title: 'Go to Uploads',
    content:
      "Now let's head to the Uploads section where you create and manage your video projects.",
  },
  {
    id: 'create-draft-button',
    target: '[data-tour="drafts-create-draft-button"]',
    skipBeacon: true,
    placement: 'bottom',
    scrollOffset: 80,
    title: 'Create a New Draft',
    content:
      'Click "Create draft" to start a new project. This opens a form where you add your video details.',
  },
  {
    id: 'draft-platforms',
    target: '[data-tour="draft-platforms"]',
    skipBeacon: true,
    placement: 'auto',
    title: 'Choose Target Platforms',
    content:
      'Select which platforms you want to distribute to (e.g. YouTube, Vimeo). You can customise settings per platform later.',
  },
  {
    id: 'draft-title-input',
    target: '[data-tour="draft-title-input"]',
    skipBeacon: true,
    placement: 'auto',
    title: 'Add Your Video Title',
    content:
      'Give your video a title. This will be used for all platforms unless you customise it per platform.',
  },
  {
    id: 'draft-upload-section',
    target: '[data-tour="draft-upload-section"]',
    skipBeacon: true,
    placement: 'auto',
    title: 'Upload Your Video',
    content:
      'You can upload a video file here. VideoSphere will prepare it for distribution across your selected platforms.',
  },
  {
    id: 'draft-save',
    target: '[data-tour="draft-save-button"]',
    skipBeacon: true,
    placement: 'auto',
    title: 'Save or Publish',
    content:
      "Save your work as a draft, or upload and distribute it when you're ready to publish. Click Next and we'll close this practice draft, then take a look at livestreams.",
  },
  {
    id: 'livestreams-new-button',
    target: '[data-tour="livestreams-new-button"]',
    skipBeacon: true,
    placement: 'bottom',
    scrollOffset: 80,
    title: 'Plan a Livestream',
    content:
      'Use "New livestream" to prepare a broadcast: add its title, description and thumbnail, choose your connected platforms, and schedule it. Livestreams move from Drafts to Scheduled, Live, and then Streamed.',
  },
  {
    id: 'translation-nav-link',
    // NOTE: The actual target is overridden in OnboardingTour.tsx with a
    // visibility-checking function (desktop sidebar vs. mobile drawer trigger).
    target: '[data-tour="translation-nav-link-desktop"], [data-tour="translation-nav-link-mobile"]',
    skipBeacon: true,
    placement: 'auto',
    scrollOffset: 80,
    title: 'Live Translation',
    content: "Last stop: let's look at live audio translation for your livestreams.",
  },
  {
    id: 'translation-overview',
    target: '[data-tour="translation-overview"]',
    skipBeacon: true,
    placement: 'auto',
    scrollOffset: 80,
    title: "You're All Set!",
    content:
      'Add your own speech-to-text and translation provider keys here. Saving them creates your translation channel, so you can stream live audio for translation. Click Finish to complete this tour.',
  },
];
