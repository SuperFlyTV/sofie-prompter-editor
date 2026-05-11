import {
	ExpectedPackageId,
	PartDisplayType,
	PartId,
	protectString,
	RundownId,
	RundownPlaylistId,
	SegmentId,
} from '@sofie-prompter-editor/shared-model'
import { LoggerInstance } from '../lib/logger.js'
import { Store } from '../data-stores/Store.js'
import { ContentProvider } from './IContentProvider.js'
import { IPrompterRealtime } from './IPrompterRealtime.js'
import { MockPrompterRealtime } from './MockPrompterRealtime.js'

const MOCK_PLAYLIST_ID = protectString<RundownPlaylistId>('mock-playlist')
const MOCK_RUNDOWN_ID = protectString<RundownId>('mock-rundown')
const MOCK_SEGMENT_ID = protectString<SegmentId>('mock-segment')
const MOCK_PART_ID = protectString<PartId>('mock-part')
const MOCK_PACKAGE_ID = protectString<ExpectedPackageId>('mock-package')

export class MockContentProvider extends ContentProvider {
	private readonly realtime = new MockPrompterRealtime()

	constructor(
		private readonly log: LoggerInstance,
		store: Store
	) {
		super(store)
	}

	getRealtime(): IPrompterRealtime | undefined {
		return this.realtime
	}

	async init(): Promise<void> {
		this.log.info('MockContentProvider: seeding demo data')

		this.store.playlists.create({
			_id: MOCK_PLAYLIST_ID,
			label: 'Mock playlist',
			created: Date.now(),
			modified: Date.now(),
			isActive: true,
			rehearsal: false,
			startedPlayback: undefined,
			loaded: true,
		})

		this.store.rundowns.upsertRundown({
			_id: MOCK_RUNDOWN_ID,
			playlistId: MOCK_PLAYLIST_ID,
			label: 'Mock rundown',
			rank: 0,
		})

		this.store.segments.create({
			_id: MOCK_SEGMENT_ID,
			playlistId: MOCK_PLAYLIST_ID,
			rundownId: MOCK_RUNDOWN_ID,
			label: 'Mock segment',
			rank: 0,
			isHidden: false,
		})

		this.store.partScripts.upsertPartScript({
			_id: MOCK_PART_ID,
			scriptContents: '# Mock script\n\nHello from **MockContentProvider**.',
			editedScriptContents: undefined,
			scriptPackageInfo: {
				packageId: MOCK_PACKAGE_ID,
				contentVersionHash: 'mock-hash',
			},
		})

		this.store.parts.upsertBasePart({
			_id: MOCK_PART_ID,
			playlistId: MOCK_PLAYLIST_ID,
			rundownId: MOCK_RUNDOWN_ID,
			segmentId: MOCK_SEGMENT_ID,
			rank: 0,
			isOnAir: false,
			isNext: false,
			label: 'Mock part',
			display: { type: PartDisplayType.Other, label: 'Mock' },
			scriptPackageInfo: {
				packageId: MOCK_PACKAGE_ID,
				contentVersionHash: 'mock-hash',
			},
			scriptContents: '',
		})
	}

	async dispose(): Promise<void> {
		this.store.parts.dispose()
	}
}
