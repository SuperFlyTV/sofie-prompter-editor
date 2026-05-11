import EventEmitter from 'eventemitter3'
import { Store } from '../data-stores/Store.js'
import { IPrompterRealtime } from './IPrompterRealtime.js'

export interface ContentProviderEvents {
	connected: []
	disconnected: []
}

/**
 * Pluggable source that fills MobX stores. Sofie uses DDP + transformers; mock uses static data.
 */
export abstract class ContentProvider extends EventEmitter<ContentProviderEvents> {
	constructor(protected readonly store: Store) {
		super()
	}

	abstract init(): Promise<void>
	abstract dispose(): Promise<void>

	/** Feathers uses this for playlist subs and script writes; return undefined if unsupported */
	abstract getRealtime(): IPrompterRealtime | undefined
}
