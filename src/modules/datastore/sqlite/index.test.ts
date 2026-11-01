import { DatastoreOperation } from '../types';
import { SQLiteConnection } from './connection';
import { SQLiteDatastore } from './index';

jest.mock('node:sqlite', () => (process as any).getBuiltinModule('node:sqlite'), { virtual: true });

const buildTrack = (overrides: Record<string, any> = {}) => ({
  id: 'track-1',
  provider: 'media_local',
  provider_id: 'provider-track-1',
  sync_timestamp: 100,
  track_name: 'Track One',
  track_number: 1,
  track_duration: 180,
  track_artist_ids: ['artist-1'],
  track_album_id: 'album-1',
  extra: {
    file_path: '/music/track-one.mp3',
  },
  ...overrides,
});

describe('SQLiteDatastore', () => {
  let datastore: SQLiteDatastore;

  beforeEach(() => {
    datastore = new SQLiteDatastore(':memory:');
  });

  afterEach(() => {
    datastore.close();
  });

  it('serializes and hydrates datastore values according to the schema', () => {
    const provider = datastore.insert('media_providers', {
      id: 'provider-1',
      identifier: 'media_local',
      enabled: true,
      settings: {
        library: {
          directories: ['/music'],
        },
      },
      options: ['local'],
      sync_started_at: null,
      sync_finished_at: null,
    });

    expect(provider).toEqual({
      id: 'provider-1',
      identifier: 'media_local',
      enabled: true,
      settings: {
        library: {
          directories: ['/music'],
        },
      },
      options: ['local'],
      sync_started_at: null,
      sync_finished_at: null,
    });
  });

  it('preserves the stored id when an upsert updates an existing record', () => {
    datastore.insert('media_tracks', buildTrack());

    const updated = datastore.upsert('media_tracks', {
      provider: 'media_local',
      provider_id: 'provider-track-1',
    }, buildTrack({
      id: 'replacement-id',
      track_name: 'Updated Track',
      sync_timestamp: 200,
    }));

    expect(updated.id).toBe('track-1');
    expect(updated.track_name).toBe('Updated Track');
    expect(updated.sync_timestamp).toBe(200);
    expect(datastore.count('media_tracks')).toBe(1);
  });

  it('applies filters, sorting and pagination together', () => {
    datastore.insert('media_tracks', buildTrack());
    datastore.insert('media_tracks', buildTrack({
      id: 'track-2',
      provider_id: 'provider-track-2',
      track_name: 'Track Two',
      track_duration: 240,
    }));
    datastore.insert('media_tracks', buildTrack({
      id: 'track-3',
      provider_id: 'provider-track-3',
      track_name: 'Track Three',
      track_duration: 300,
    }));

    const tracks = datastore.find('media_tracks', {
      filter: {
        track_duration: {
          $gte: 200,
        },
      },
      sort: {
        track_duration: -1,
      },
      skip: 1,
      limit: 1,
    });

    expect(tracks.map(track => track.id)).toEqual(['track-2']);
  });

  it('executes search and JSON artist membership lookups', () => {
    datastore.insert('media_tracks', buildTrack({
      track_name: 'Northern Lights',
      track_artist_ids: ['artist-1', 'artist-2'],
    }));
    datastore.insert('media_tracks', buildTrack({
      id: 'track-2',
      provider_id: 'provider-track-2',
      track_name: 'Southern Sky',
      track_artist_ids: ['artist-3'],
    }));

    const searchResults = datastore.executeOperation(
      'media_tracks',
      DatastoreOperation.SearchByName,
      { query: 'LIGHTS' },
    );
    const artistResults = datastore.executeOperation(
      'media_tracks',
      DatastoreOperation.FindTracksByArtistId,
      { artistId: 'artist-2' },
    );

    expect(searchResults.map((track: any) => track.id)).toEqual(['track-1']);
    expect(artistResults.map((track: any) => track.id)).toEqual(['track-1']);
  });
});

describe('SQLiteConnection.transaction', () => {
  it('rolls back all writes when the operation fails', () => {
    const database = new SQLiteConnection(':memory:');
    database.exec('CREATE TABLE test_records (id TEXT PRIMARY KEY);');

    expect(() => database.transaction(() => {
      database.prepare('INSERT INTO test_records (id) VALUES (?)').run('record-1');
      throw new Error('operation failed');
    })).toThrow('operation failed');

    expect(database.prepare('SELECT COUNT(*) AS count FROM test_records').get()).toEqual({
      count: 0,
    });
    database.close();
  });
});
