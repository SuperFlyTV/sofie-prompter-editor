import { comparer, IReactionDisposer, reaction } from 'mobx'
import isEqual from 'lodash.isequal'
import { LoggerInstance } from '../lib/logger.js'
import { ConfigOptions } from '../lib/config.js'
import { ProcessHandler } from '../lib/ProcessHandler.js'
import { Store } from '../data-stores/Store.js'
import { Transformers } from '../sofie-core-connection/dataTransformers/Transformers.js'
import { SubscriberManager } from '../sofie-core-connection/SubscriberManager.js'
import { SofieCoreConnection } from '../sofie-core-connection/SofieCoreConnection.js'
import * as Core from '../sofie-core-connection/CoreDataTypes/index.js'
import { ContentProvider } from './IContentProvider.js'
import { IPrompterRealtime } from './IPrompterRealtime.js'
import { SofieScriptPersistence } from './SofieScriptPersistence.js'
import { SofiePrompterRealtimeAdapter } from './SofiePrompterRealtimeAdapter.js'

export class SofieDDPProvider extends ContentProvider {
	private readonly transformers: Transformers
	private readonly subscriberManager: SubscriberManager
	private readonly connection: SofieCoreConnection
	private scriptPersistence: SofieScriptPersistence | undefined
	private realtimeAdapter: SofiePrompterRealtimeAdapter | undefined

	private readonly disposers: IReactionDisposer[] = []
	private readonly rundownDisposers = new Map<Core.RundownId, IReactionDisposer>()
	private readonly partDisposers = new Map<Core.PartId, IReactionDisposer>()
	private readonly partScriptDisposers = new Map<Core.PartId, IReactionDisposer>()

	constructor(
		private readonly log: LoggerInstance,
		store: Store,
		private readonly options: ConfigOptions,
		private readonly processHandler: ProcessHandler
	) {
		super(store)
		this.transformers = new Transformers()
		this.subscriberManager = new SubscriberManager(this.log)
		this.connection = new SofieCoreConnection(
			this.log,
			this.options,
			this.processHandler,
			this.store,
			this.transformers,
			this.subscriberManager
		)
	}

	getRealtime(): IPrompterRealtime | undefined {
		return this.realtimeAdapter
	}

	async init(): Promise<void> {
		const forward = (ev: 'connected' | 'disconnected') => () => this.emit(ev)
		this.connection.on('connected', forward('connected'))
		this.connection.on('disconnected', forward('disconnected'))

		await this.connection.initialized

		this.scriptPersistence = new SofieScriptPersistence(
			this.log.category('SofieScriptPersistence'),
			this.connection.core,
			this.store
		)
		this.realtimeAdapter = new SofiePrompterRealtimeAdapter(this.connection, this.scriptPersistence)

		this.registerSubscriberReactions()
		this.registerRundownSync()
		this.registerPartSync()
		this.registerPartScriptSync()
	}

	private registerSubscriberReactions(): void {
		this.disposers.push(
			reaction(
				() => this.transformers.rundowns.rundownIds.slice(),
				(ids) => {
					this.subscriberManager.subscribeToRundowns(ids)
				},
				{ fireImmediately: true, equals: comparer.shallow }
			)
		)
		this.disposers.push(
			reaction(
				() => this.transformers.rundowns.showStyleBaseIds.slice(),
				(ids) => {
					this.subscriberManager.setShowStyleBaseSubscriptions(ids)
				},
				{ fireImmediately: true, equals: comparer.shallow }
			)
		)
		this.disposers.push(
			reaction(
				() => this.transformers.rundowns.showStyleVariantIds.slice(),
				(ids) => {
					this.subscriberManager.setShowStyleVariantSubscriptions(ids)
				},
				{ fireImmediately: true, equals: comparer.shallow }
			)
		)
	}

	private registerRundownSync(): void {
		this.disposers.push(
			reaction(
				() => this.transformers.rundowns.rundownIds.slice(),
				(coreRundownIds) => {
					const coreRundownIdSet = new Set(coreRundownIds)

					for (const coreRundownId of this.rundownDisposers.keys()) {
						if (!coreRundownIdSet.has(coreRundownId)) {
							const disposer = this.rundownDisposers.get(coreRundownId)
							if (disposer) {
								disposer()
								this.rundownDisposers.delete(coreRundownId)
								const rundownId = this.transformers.rundowns.transformRundownId(coreRundownId)
								this.store.rundowns.removeRundown(rundownId)
							}
						}
					}

					for (const coreRundownId of coreRundownIds) {
						if (!this.rundownDisposers.has(coreRundownId)) {
							this.rundownDisposers.set(
								coreRundownId,
								reaction(
									() => this.transformers.rundowns.getTransformedRundown(coreRundownId),
									(rundown) => {
										const rundownId = this.transformers.rundowns.transformRundownId(coreRundownId)
										if (rundown) {
											this.store.rundowns.upsertRundown(rundown)
										} else {
											this.store.rundowns.removeRundown(rundownId)
										}
									},
									{ fireImmediately: true, equals: isEqual }
								)
							)
						}
					}
				},
				{ fireImmediately: true, equals: comparer.shallow }
			)
		)
	}

	private registerPartSync(): void {
		this.disposers.push(
			reaction(
				() => this.transformers.parts.partIds.slice(),
				(corePartIds) => {
					const corePartIdSet = new Set(corePartIds)

					for (const corePartId of this.partDisposers.keys()) {
						if (!corePartIdSet.has(corePartId)) {
							const disposer = this.partDisposers.get(corePartId)
							if (disposer) {
								disposer()
								this.partDisposers.delete(corePartId)
								const partId = this.transformers.parts.transformPartId(corePartId)
								this.store.parts.removeBasePart(partId)
							}
						}
					}

					for (const corePartId of corePartIds) {
						if (!this.partDisposers.has(corePartId)) {
							this.partDisposers.set(
								corePartId,
								reaction(
									() => this.transformers.parts.getTransformedPart(corePartId),
									(part) => {
										const partId = this.transformers.parts.transformPartId(corePartId)
										if (part) {
											this.store.parts.upsertBasePart(part)
										} else {
											this.store.parts.removeBasePart(partId)
										}
									},
									{ fireImmediately: true, equals: isEqual }
								)
							)
						}
					}
				},
				{ fireImmediately: true, equals: comparer.shallow }
			)
		)
	}

	private registerPartScriptSync(): void {
		this.disposers.push(
			reaction(
				() => this.transformers.expectedPackages.partIds.slice(),
				(corePartIds) => {
					const corePartIdSet = new Set(corePartIds)

					for (const corePartId of this.partScriptDisposers.keys()) {
						if (!corePartIdSet.has(corePartId)) {
							const disposer = this.partScriptDisposers.get(corePartId)
							if (disposer) {
								disposer()
								this.partScriptDisposers.delete(corePartId)
								const partId = this.transformers.expectedPackages.transformPartId(corePartId)
								this.store.partScripts.removePartScript(partId)
							}
						}
					}

					for (const corePartId of corePartIds) {
						if (!this.partScriptDisposers.has(corePartId)) {
							this.partScriptDisposers.set(
								corePartId,
								reaction(
									() => this.transformers.expectedPackages.getTransformedScriptForPart(corePartId),
									(partScript) => {
										const partId = this.transformers.expectedPackages.transformPartId(corePartId)
										if (partScript) {
											this.store.partScripts.upsertPartScript(partScript)
										} else {
											this.store.partScripts.removePartScript(partId)
										}
									},
									{ fireImmediately: true, equals: isEqual }
								)
							)
						}
					}
				},
				{ fireImmediately: true, equals: comparer.shallow }
			)
		)
	}

	async dispose(): Promise<void> {
		for (const d of this.rundownDisposers.values()) {
			d()
		}
		this.rundownDisposers.clear()
		for (const d of this.partDisposers.values()) {
			d()
		}
		this.partDisposers.clear()
		for (const d of this.partScriptDisposers.values()) {
			d()
		}
		this.partScriptDisposers.clear()

		for (const d of this.disposers) {
			d()
		}
		this.disposers.length = 0

		this.store.parts.dispose()
		await this.connection.destroy()
	}
}
