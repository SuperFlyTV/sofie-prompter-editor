import WebSocket, { RawData } from 'ws'
import { createHash } from 'node:crypto'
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

type SubscriptionName = 'resolvedPlaylist'

type LsgEvent =
	| {
			event: 'subscriptionStatus'
			reqid: number
			subscription: { name: string; status: string }
			errorMessage?: string
	  }
	| { event: 'heartbeat' }
	| { event: 'pong'; reqid: number }
	| ResolvedPlaylistEvent

type PlaylistActivationStatus = 'deactivated' | 'rehearsal' | 'activated'

interface PlaylistStatusBase {
	id: string
	externalId: string
	name: string
	activationStatus: PlaylistActivationStatus
}

interface ResolvedPlaylistEvent extends PlaylistStatusBase {
	event: 'resolvedPlaylist'
	currentPartInstanceId: string | null
	nextPartInstanceId: string | null
	timing?: {
		startedPlayback: number | null
		expectedDurationMs: number | null
		expectedEnd: number | null
		type: 'forward' | 'back'
	}
	rundowns: ResolvedRundown[]
}

interface ResolvedRundown {
	id: string
	name: string
	rank: number
	segments: ResolvedSegment[]
}

interface ResolvedSegment {
	id: string
	name: string
	rank: number
	isHidden: boolean
	parts: ResolvedPart[]
}

interface ResolvedPart {
	id: string
	name: string
	segmentId: string
	rank: number
	invalid: boolean
	state?: 'current' | 'next'
	identifier?: string
	pieces: ResolvedPiece[]
}

interface ResolvedPiece {
	id: string
	name: string
	publicData?: unknown
}

export class LiveStatusGatewayProvider extends ContentProvider {
	private ws: WebSocket | undefined
	private disposed = false
	private reconnectTimer: NodeJS.Timeout | undefined
	private reqId = 1

	private lastPlaylistId: RundownPlaylistId | undefined
	private lastRundownIds = new Set<RundownId>()
	private lastSegmentIds = new Set<SegmentId>()
	private lastPartIds = new Set<PartId>()

	constructor(
		private readonly log: LoggerInstance,
		store: Store,
		private readonly url: string
	) {
		super(store)
	}

	getRealtime(): IPrompterRealtime | undefined {
		// One-directional for now: no script persistence or playlist subscription API.
		return undefined
	}

	async init(): Promise<void> {
		this.disposed = false
		this.connect()
	}

	async dispose(): Promise<void> {
		this.disposed = true
		if (this.reconnectTimer) clearTimeout(this.reconnectTimer)
		this.reconnectTimer = undefined

		if (this.ws) {
			try {
				this.ws.removeAllListeners()
				this.ws.close()
			} catch {
				// ignore
			}
		}
		this.ws = undefined

		this.store.parts.dispose()
	}

	private connect(): void {
		if (this.disposed) return

		this.log.info(`LiveStatusGatewayProvider: connecting to ${this.url}`)
		const ws = new WebSocket(this.url)
		this.ws = ws

		ws.on('open', () => {
			this.emit('connected')
			this.subscribe('resolvedPlaylist')
		})

		ws.on('message', (data: RawData) => {
			const text = typeof data === 'string' ? data : data.toString('utf8')
			this.onMessage(text)
		})

		ws.on('close', () => {
			this.emit('disconnected')
			this.ws = undefined
			this.scheduleReconnect()
		})

		ws.on('error', (err: Error) => {
			this.log.warn(`LiveStatusGatewayProvider websocket error: ${String(err)}`)
		})
	}

	private scheduleReconnect(): void {
		if (this.disposed) return
		if (this.reconnectTimer) return

		this.reconnectTimer = setTimeout(() => {
			this.reconnectTimer = undefined
			this.connect()
		}, 1000)
	}

	private subscribe(name: SubscriptionName): void {
		if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return

		const payload = {
			event: 'subscribe',
			subscription: { name },
			reqid: this.reqId++,
		}
		this.ws.send(JSON.stringify(payload))
	}

	private onMessage(raw: string): void {
		let msg: LsgEvent
		try {
			msg = JSON.parse(raw) as LsgEvent
		} catch {
			this.log.warn(`LiveStatusGatewayProvider: failed to parse message: ${raw.slice(0, 200)}`)
			return
		}

		switch (msg.event) {
			case 'resolvedPlaylist':
				this.applyResolvedPlaylist(msg)
				break
			case 'subscriptionStatus':
				if (msg.errorMessage) {
					this.log.warn(
						`LiveStatusGatewayProvider: subscriptionStatus error for "${msg.subscription?.name}": ${msg.errorMessage}`
					)
				}
				break
			case 'heartbeat':
			case 'pong':
				// ignore
				break
			default:
				break
		}
	}

	private applyResolvedPlaylist(ev: ResolvedPlaylistEvent): void {
		const now = Date.now()

		if (!ev.id) {
			this.log.warn('LiveStatusGatewayProvider: resolvedPlaylist missing id, ignoring')
			return
		}

		const playlistId = protectString<RundownPlaylistId>(ev.id)

		// If playlist changes, aggressively clear old cached ids to avoid stale data.
		if (this.lastPlaylistId && this.lastPlaylistId !== playlistId) {
			for (const partId of this.lastPartIds) this.store.parts.removeBasePart(partId)
			for (const partId of this.lastPartIds) this.store.partScripts.removePartScript(partId)
			for (const segmentId of this.lastSegmentIds) this.store.segments.remove(segmentId)
			for (const rundownId of this.lastRundownIds) this.store.rundowns.removeRundown(rundownId)
			this.store.playlists.remove(this.lastPlaylistId)

			this.lastRundownIds.clear()
			this.lastSegmentIds.clear()
			this.lastPartIds.clear()
		}
		this.lastPlaylistId = playlistId

		this.store.playlists.update({
			_id: playlistId,
			label: ev.name,
			created: now,
			modified: now,
			loaded: true,
			isActive: ev.activationStatus === 'activated' || ev.activationStatus === 'rehearsal',
			rehearsal: ev.activationStatus === 'rehearsal',
			startedPlayback: ev.timing?.startedPlayback ?? undefined,
		})

		const newRundownIds = new Set<RundownId>()
		const newSegmentIds = new Set<SegmentId>()
		const newPartIds = new Set<PartId>()

		for (const rundown of ev.rundowns ?? []) {
			const rundownId = protectString<RundownId>(rundown.id)
			newRundownIds.add(rundownId)
			this.store.rundowns.upsertRundown({
				_id: rundownId,
				playlistId,
				label: rundown.name,
				rank: rundown.rank,
			})

			for (const seg of rundown.segments ?? []) {
				const segmentId = protectString<SegmentId>(seg.id)
				newSegmentIds.add(segmentId)
				this.store.segments.update({
					_id: segmentId,
					playlistId,
					rundownId,
					label: seg.name,
					rank: seg.rank,
					isHidden: seg.isHidden,
				})

				for (const part of seg.parts ?? []) {
					const partId = protectString<PartId>(part.id)
					newPartIds.add(partId)

					const isOnAir = part.state === 'current'
					const isNext = part.state === 'next'

					this.store.parts.upsertBasePart({
						_id: partId,
						playlistId,
						rundownId,
						segmentId,
						rank: part.rank,
						isOnAir,
						isNext,
						label: part.name,
						identifier: part.identifier,
						invalid: part.invalid,
						isNew: false,
						display: { type: PartDisplayType.Other, label: '' },
						scriptContents: '',
						scriptPackageInfo: null,
						editedScriptContents: undefined,
					})

					const fullScript = this.extractFullScript(part.pieces)
					if (fullScript !== undefined) {
						const packageId = protectString<ExpectedPackageId>(this.pickScriptPackageId(part.pieces, partId))
						const contentVersionHash = this.hashScript(fullScript)

						this.store.partScripts.upsertPartScript({
							_id: partId,
							scriptContents: fullScript,
							editedScriptContents: undefined,
							scriptPackageInfo: {
								packageId,
								contentVersionHash,
							},
						})
					}
				}
			}
		}

		// Remove stale entities
		for (const oldPartId of this.lastPartIds) {
			if (!newPartIds.has(oldPartId)) {
				this.store.parts.removeBasePart(oldPartId)
				this.store.partScripts.removePartScript(oldPartId)
			}
		}
		for (const oldSegmentId of this.lastSegmentIds) {
			if (!newSegmentIds.has(oldSegmentId)) {
				this.store.segments.remove(oldSegmentId)
			}
		}
		for (const oldRundownId of this.lastRundownIds) {
			if (!newRundownIds.has(oldRundownId)) {
				this.store.rundowns.removeRundown(oldRundownId)
			}
		}

		this.lastPartIds = newPartIds
		this.lastSegmentIds = newSegmentIds
		this.lastRundownIds = newRundownIds
	}

	private extractFullScript(pieces: ResolvedPiece[] | undefined): string | undefined {
		for (const piece of pieces ?? []) {
			const pd = piece.publicData as any
			if (pd && typeof pd.fullScript === 'string') {
				return pd.fullScript
			}
		}
		return undefined
	}

	private pickScriptPackageId(pieces: ResolvedPiece[] | undefined, partId: PartId): string {
		for (const piece of pieces ?? []) {
			const pd = piece.publicData as any
			if (pd && typeof pd.fullScript === 'string' && typeof piece.id === 'string' && piece.id) {
				return piece.id
			}
		}
		return `lsg-script-${partId}`
	}

	private hashScript(script: string): string {
		return createHash('sha1').update(script, 'utf8').digest('hex')
	}
}

