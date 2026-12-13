import { describe, expect, it } from 'vitest';
import {
  isSermonAudioPostUploadFailure,
  platformUploadNeedsSourceReupload,
} from '@/lib/uploads/platform-upload-failure';

describe('platformUploadNeedsSourceReupload', () => {
  it('is true for failed rows with missing R2', () => {
    expect(
      platformUploadNeedsSourceReupload({
        status: 'failed',
        r2FileAvailable: false,
        platformVideoId: null,
      })
    ).toBe(true);
  });

  it('is false when R2 is still available', () => {
    expect(
      platformUploadNeedsSourceReupload({
        status: 'failed',
        r2FileAvailable: true,
        platformVideoId: '',
      })
    ).toBe(false);
  });

  it('is false for SermonAudio processing timeouts that already have a sermon id', () => {
    expect(
      platformUploadNeedsSourceReupload({
        platform: 'sermon_audio',
        status: 'failed',
        r2FileAvailable: false,
        platformVideoId: 'sa-sermon-1',
        errorMessage:
          'SERMONAUDIO_PROCESSING_TIMEOUT: SermonAudio video processing did not complete after 120 poll attempts.',
      })
    ).toBe(false);
  });

  it('stays true when a sermon id exists but the failure is not a post-upload marker', () => {
    expect(
      platformUploadNeedsSourceReupload({
        platform: 'sermon_audio',
        status: 'failed',
        r2FileAvailable: false,
        platformVideoId: 'sa-sermon-1',
        errorMessage: 'SERMONAUDIO_MEDIA_UPLOAD_FAILED: SermonAudio video upload failed.',
      })
    ).toBe(true);
  });
});

describe('isSermonAudioPostUploadFailure', () => {
  it('requires sermon id plus a processing/publish error marker', () => {
    expect(
      isSermonAudioPostUploadFailure({
        platform: 'sermon_audio',
        status: 'failed',
        platformVideoId: '12345',
        errorMessage: 'SERMONAUDIO_PROCESSING_TIMEOUT: timed out',
      })
    ).toBe(true);
    expect(
      isSermonAudioPostUploadFailure({
        platform: 'sermon_audio',
        status: 'failed',
        platformVideoId: '12345',
        errorMessage: 'SERMONAUDIO_PUBLISH_FAILED: publish failed',
      })
    ).toBe(true);
    expect(
      isSermonAudioPostUploadFailure({
        platform: 'sermon_audio',
        status: 'failed',
        platformVideoId: '12345',
        errorMessage: 'SERMONAUDIO_MEDIA_UPLOAD_FAILED: upload failed',
      })
    ).toBe(false);
    expect(
      isSermonAudioPostUploadFailure({
        platform: 'sermon_audio',
        status: 'failed',
        platformVideoId: '',
        errorMessage: 'SERMONAUDIO_PROCESSING_TIMEOUT: timed out',
      })
    ).toBe(false);
  });
});
