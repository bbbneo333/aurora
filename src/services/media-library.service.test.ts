import { MediaLibraryActions } from '../enums';

const mockDispatch = jest.fn();
const mockFindMediaProviderByIdentifier = jest.fn();
const mockUpdateMediaProviderByIdentifier = jest.fn();
const mockRevalidatePlayer = jest.fn();

jest.mock('../store', () => ({
  __esModule: true,
  default: {
    dispatch: mockDispatch,
  },
}));

jest.mock('../datastores', () => ({
  MediaAlbumDatastore: {},
  MediaArtistDatastore: {},
  MediaProviderDatastore: {
    findMediaProviderByIdentifier: mockFindMediaProviderByIdentifier,
    updateMediaProviderByIdentifier: mockUpdateMediaProviderByIdentifier,
  },
  MediaTrackDatastore: {},
}));

jest.mock('./media-player.service', () => ({
  __esModule: true,
  default: {
    revalidatePlayer: mockRevalidatePlayer,
  },
}));

const { MediaLibraryService } = require('./media-library.service');

describe('MediaLibraryService sync lifecycle', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockUpdateMediaProviderByIdentifier.mockResolvedValue(undefined);
    mockRevalidatePlayer.mockResolvedValue(undefined);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('records and announces the start of a provider sync', async () => {
    jest.spyOn(Date, 'now').mockReturnValue(1000);
    mockFindMediaProviderByIdentifier.mockResolvedValue({
      identifier: 'media_local',
    });

    await MediaLibraryService.startMediaTrackSync('media_local');

    expect(mockUpdateMediaProviderByIdentifier).toHaveBeenCalledWith('media_local', {
      sync_started_at: 1000,
      sync_finished_at: null,
    });
    expect(mockDispatch).toHaveBeenCalledWith({
      type: MediaLibraryActions.StartSync,
      data: {
        mediaProviderIdentifier: 'media_local',
      },
    });
  });

  it('rejects a sync start for an unknown provider', async () => {
    mockFindMediaProviderByIdentifier.mockResolvedValue(undefined);

    await expect(MediaLibraryService.startMediaTrackSync('missing'))
      .rejects.toThrow('Provider not found - missing');

    expect(mockUpdateMediaProviderByIdentifier).not.toHaveBeenCalled();
    expect(mockDispatch).not.toHaveBeenCalled();
  });

  it('finishes a valid sync only after the player has been revalidated', async () => {
    jest.spyOn(Date, 'now').mockReturnValue(2000);
    mockFindMediaProviderByIdentifier.mockResolvedValue({
      identifier: 'media_local',
      sync_started_at: 1000,
      sync_finished_at: null,
    });

    await MediaLibraryService.finishMediaTrackSync('media_local');

    expect(mockRevalidatePlayer).toHaveBeenCalledTimes(1);
    expect(mockUpdateMediaProviderByIdentifier).toHaveBeenCalledWith('media_local', {
      sync_finished_at: 2000,
    });
    expect(mockDispatch).toHaveBeenCalledWith({
      type: MediaLibraryActions.FinishSync,
      data: {
        mediaProviderIdentifier: 'media_local',
        mediaSyncStartTimestamp: 1000,
      },
    });
  });

  it('does not finalize the provider when revalidation fails', async () => {
    mockFindMediaProviderByIdentifier.mockResolvedValue({
      identifier: 'media_local',
      sync_started_at: 1000,
      sync_finished_at: null,
    });
    mockRevalidatePlayer.mockRejectedValue(new Error('revalidation failed'));

    await expect(MediaLibraryService.finishMediaTrackSync('media_local'))
      .rejects.toThrow('revalidation failed');

    expect(mockUpdateMediaProviderByIdentifier).not.toHaveBeenCalled();
    expect(mockDispatch).not.toHaveBeenCalled();
  });

  it.each([
    { sync_started_at: null, sync_finished_at: null },
    { sync_started_at: 1000, sync_finished_at: 2000 },
  ])('rejects an invalid finish state: %o', async (providerState) => {
    mockFindMediaProviderByIdentifier.mockResolvedValue({
      identifier: 'media_local',
      ...providerState,
    });

    await expect(MediaLibraryService.finishMediaTrackSync('media_local'))
      .rejects.toThrow('Invalid sync state');

    expect(mockRevalidatePlayer).not.toHaveBeenCalled();
    expect(mockUpdateMediaProviderByIdentifier).not.toHaveBeenCalled();
    expect(mockDispatch).not.toHaveBeenCalled();
  });
});
