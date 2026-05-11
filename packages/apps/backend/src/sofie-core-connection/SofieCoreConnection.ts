import {
	CoreConnection,
	CoreOptions,
	DDPConnectorOptions,
	protectString,
	JSONBlobStringify,
	StatusCode,
} from '@sofie-automation/server-core-integration'
import { RundownPlaylistId } from '@sofie-prompter-editor/shared-model'
import {
	PeripheralDeviceCategory,
	PeripheralDeviceType,
} from '@sofie-automation/shared-lib/dist/peripheralDevice/peripheralDeviceAPI.js'
import { EventEmitter } from 'eventemitter3'
import { LoggerInstance } from '../lib/logger.js'
import { ConfigOptions } from '../lib/config.js'
import { ProcessHandler } from '../lib/ProcessHandler.js'
import { Store } from '../data-stores/Store.js'
import { DataHandler } from './dataHandlers/DataHandler.js'
import { SettingsHandler } from './dataHandlers/SettingsHandler.js'
import { RundownPlaylistHandler } from './dataHandlers/RundownPlaylistHandler.js'
import { SubscriberManager } from './SubscriberManager.js'
import { observe } from 'mobx'
import { RundownHandler } from './dataHandlers/RundownHandler.js'
import { SegmentHandler } from './dataHandlers/SegmentHandler.js'
import { PartHandler } from './dataHandlers/PartHandler.js'
import { Transformers } from './dataTransformers/Transformers.js'
import { PieceHandler } from './dataHandlers/PieceHandler.js'
import { ShowStyleBaseHandler } from './dataHandlers/ShowStyleBaseHandler.js'
import { ExpectedPackageHandler } from './dataHandlers/ExpectedPackageHandler.js'
import * as fs from 'fs'
import * as path from 'path'
import { PackageInfoHandler } from './dataHandlers/PackageInfoHandler.js'

interface SofieCoreConnectionEvents {
	connected: []
	disconnected: []
}

export class SofieCoreConnection extends EventEmitter<SofieCoreConnectionEvents> {
	public initialized: Promise<void>
	readonly core: CoreConnection
	private isInitialized = false
	private destroyed = false
	private log: LoggerInstance
	private statuses: Map<string, { status: StatusCode; message: string }> = new Map()

	private coreDataHandlers: DataHandler[] = []

	constructor(
		log: LoggerInstance,
		options: ConfigOptions,
		processHandler: ProcessHandler,
		private store: Store,
		private readonly transformers: Transformers,
		private readonly subscriberManager: SubscriberManager
	) {
		super()
		this.log = log.category('SofieCoreConnection')

		const packageJSONPath = path.resolve('package.json')
		const packageJson = JSON.parse(fs.readFileSync(packageJSONPath, 'utf-8'))

		const coreOptions: CoreOptions = {
			deviceId: protectString(options.deviceId || 'prompter_editor'),
			deviceToken: options.deviceToken || 'superSecretToken',
			deviceCategory: PeripheralDeviceCategory.PACKAGE_MANAGER, // todo
			deviceType: 'prompter_editor' as PeripheralDeviceType, // todo
			deviceName: 'Prompter Editor',

			documentationUrl: 'https://github.com/nrkno/sofie-prompter-editor',
			versions: {
				_process: packageJson.version,
			}, // todo
			configManifest: {
				deviceConfigSchema: JSONBlobStringify({}),
				subdeviceManifest: {},
			},
		}

		this.core = new CoreConnection(coreOptions)

		this.initialized = Promise.resolve().then(async () => {
			this.core.onConnected(() => this.emit('connected'))
			this.core.onDisconnected(() => this.emit('disconnected'))
			this.core.onError((err) => {
				this.log.error(`Core Error: ${typeof err === 'string' ? err : err.message || err.toString() || err}`)
			})

			const ddpConfig: DDPConnectorOptions = {
				host: options.coreHost,
				port: options.corePort,
			}
			if (processHandler.certificates.length) {
				ddpConfig.tlsOpts = {
					ca: processHandler.certificates,
				}
			}

			await this.core.init(ddpConfig)

			this.log.info('DeviceId: ' + this.core.deviceId)
			this.log.info('Setting up data handlers..')
			await this.setupDataHandlers()
			this.log.info('Setting up subscriptions..')
			await this.setupCoreSubscriptions()

			const peripheralDevice = await this.core.getPeripheralDevice()
			if (!peripheralDevice.studioId) {
				this.setStatus('notSetup', StatusCode.BAD, 'Not assigned to a studio')
			}

			await this.updateCoreStatus()

			this.log.info(`Device studioId: "${peripheralDevice.studioId}"`)

			if (!peripheralDevice.studioId) {
				this.log.warn('------------------------------------------------------')
				this.log.warn('Not setup yet, exiting process!')
				this.log.warn('To setup, go into Core and add this device to a Studio')
				this.log.warn('------------------------------------------------------')
				process.exit(1) // eslint-disable-line no-process-exit
				return
			}

			this.isInitialized = true
			await this.updateCoreStatus()
		})
	}
	async destroy(): Promise<void> {
		this.destroyed = true
		await this.updateCoreStatus()
		await this.core.destroy()
	}
	public subscribeToPlaylist(playlistId: RundownPlaylistId) {
		this.subscriberManager.subscribeToPlaylist(playlistId)
	}
	public unsubscribeFromPlaylistIfNoOneIsListening(playlistId: RundownPlaylistId, subscriberCount: number) {
		if (subscriberCount === 0) {
			this.subscriberManager.unsubscribeFromPlaylist(playlistId)
		}
	}
	public getSubscribedPlaylists() {
		return this.subscriberManager.getSubscribedPlaylists()
	}

	private setStatus(id: string, status: StatusCode, message: string): void {
		this.statuses.set(id, { status, message })
		this.updateCoreStatus().catch((err) => this.log.error(err))
	}
	private async updateCoreStatus(): Promise<any> {
		let statusCode = StatusCode.GOOD
		const messages: Array<string> = []

		if (this.destroyed) {
			statusCode = StatusCode.BAD
			messages.push('Shutting down')
		} else if (!this.isInitialized) {
			statusCode = StatusCode.BAD
			messages.push('Starting up...')
		} else {
			this.statuses.forEach((status) => {
				if (status.status > statusCode) statusCode = status.status
				messages.push(status.message)
			})
		}

		return this.core.setStatus({
			statusCode: statusCode,
			messages: messages,
		})
	}
	private async setupDataHandlers(): Promise<void> {
		this.coreDataHandlers.push(new SettingsHandler(this.log, this.core, this.store, this.transformers))

		this.coreDataHandlers.push(new RundownPlaylistHandler(this.log, this.core, this.store, this.transformers))

		this.coreDataHandlers.push(new RundownHandler(this.log, this.core, this.store, this.transformers))
		this.coreDataHandlers.push(new SegmentHandler(this.log, this.core, this.store, this.transformers))
		this.coreDataHandlers.push(new PartHandler(this.log, this.core, this.store, this.transformers))
		this.coreDataHandlers.push(new PieceHandler(this.log, this.core, this.store, this.transformers))
		this.coreDataHandlers.push(new ExpectedPackageHandler(this.log, this.core, this.store, this.transformers))
		this.coreDataHandlers.push(new PackageInfoHandler(this.log, this.core, this.store, this.transformers))

		this.coreDataHandlers.push(new ShowStyleBaseHandler(this.log, this.core, this.store, this.transformers))

		await Promise.all(this.coreDataHandlers.map((handler) => handler.initialized))
	}
	private subscriptions: Map<string, Promise<string | void>[]> = new Map()
	private addSubscription(hash: string, subId: Promise<string>): void {
		const orgError = new Error('')
		let subs = this.subscriptions.get(hash)
		if (!subs) {
			subs = []
			this.subscriptions.set(hash, subs)
		}
		subs.push(
			subId.catch((err) => {
				this.log.error(`Error subscribing to ${hash}: ${err} ${err.stack}`)
				this.log.error(`Stack: ${orgError.stack}`)
			})
		)
	}
	private removeSubscription(hash: string): void {
		const subs = this.subscriptions.get(hash)
		if (!subs) return

		subs.forEach((sub) => {
			sub.then((subscriptionId) => {
				if (subscriptionId) this.core.unsubscribe(subscriptionId)
			})
		})
		this.subscriptions.delete(hash)
	}

	private async autoSubscribe(
		release50PublicationName: string,
		release50Params: any[],
		release51PublicationName: string | undefined,
		release51Params: any[]
	): Promise<string> {
		try {
			return await this.core.autoSubscribe(release50PublicationName, ...release50Params)
		} catch (e) {
			if (`${e}`.match(/(Match failed)|(Subscription .* not found)/)) {
				return await this.core.autoSubscribe(release51PublicationName ?? release50PublicationName, ...release51Params)
			} else {
				throw e
			}
		}
	}
	private async setupCoreSubscriptions(): Promise<void> {
		await this.autoSubscribe('rundownPlaylists', [{}], undefined, [null, null])

		observe(this.subscriberManager.playlists, (change) => {
			const playlistId = change.name
			const subHash = `playlist_${playlistId}`

			if (change.type === 'add') {
				this.log.debug('Subscribing to playlist ' + playlistId)

				this.addSubscription(
					subHash,
					this.autoSubscribe(
						'rundownPlaylists',
						[
							{
								_id: playlistId,
							},
						],
						undefined,
						[[playlistId], null]
					)
				)
				this.addSubscription(
					subHash,
					this.autoSubscribe('rundowns', [[playlistId], null], 'rundownsInPlaylists', [[playlistId]])
				)
			} else if (change.type === 'update') {
				// no-op
			} else if (change.type === 'delete') {
				this.removeSubscription(subHash)
			}
		})
		observe(this.subscriberManager.rundowns, (change) => {
			if (change.type === 'add') {
				const rundownId = change.newValue
				const subHash = `rundown_${rundownId}`

				this.log.debug('Subscribing to rundown ' + rundownId)

				this.addSubscription(
					subHash,
					this.autoSubscribe(
						'segments',
						[
							{
								rundownId: rundownId,
							},
						],
						undefined,
						[[rundownId], {}]
					)
				)
				this.addSubscription(subHash, this.autoSubscribe('parts', [rundownId], undefined, [[rundownId], null]))
				this.addSubscription(
					subHash,
					this.autoSubscribe(
						'pieces',
						[
							{
								startRundownId: rundownId,
							},
						],
						undefined,
						[[rundownId], null]
					)
				)
				this.addSubscription(
					subHash,
					this.autoSubscribe(
						'expectedPackages',
						[
							{
								fromPieceType: 'piece',
								rundownId: rundownId,
							},
						],
						undefined,
						[[rundownId], null] // TODO - this might not work
					)
				)
				this.addSubscription(
					subHash,
					this.autoSubscribe('packageInfos', [this.core.deviceId], undefined, [
						this.core.deviceId, // TODO - verify this works
					])
				)
			} else if (change.type === 'delete') {
				this.removeSubscription(`rundown_${change.oldValue}`)
			}
		})
		observe(this.subscriberManager.showStyleBases, (change) => {
			if (change.type === 'add') {
				const showStyleBaseId = change.newValue
				const subHash = `showStyleBase_${showStyleBaseId}`
				this.log.debug('Subscribing to ShowStyleBase ' + showStyleBaseId)

				this.addSubscription(
					subHash,
					this.autoSubscribe(
						'showStyleBases',
						[
							{
								_id: showStyleBaseId,
							},
						],
						undefined,
						[[showStyleBaseId]]
					)
				)
			} else if (change.type === 'delete') {
				this.removeSubscription(`showStyleBase_${change.oldValue}`)
			}
		})

		this.log.info('Core: Subscriptions are set up!')
	}
}
