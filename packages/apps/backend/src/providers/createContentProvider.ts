import { LoggerInstance } from '../lib/logger.js'
import { ConfigOptions } from '../lib/config.js'
import { ProcessHandler } from '../lib/ProcessHandler.js'
import { Store } from '../data-stores/Store.js'
import { ContentProvider } from './IContentProvider.js'
import { MockContentProvider } from './MockContentProvider.js'
import { LiveStatusGatewayProvider } from './LiveStatusGatewayProvider.js'
import { SofieDDPProvider } from './SofieDDPProvider.js'

/**
 * Instantiates the content provider without running `init()`.
 * Call `provider.init()` after attaching `connected` / `disconnected` listeners so early events are not missed.
 */
export function createContentProvider(
	log: LoggerInstance,
	store: Store,
	options: ConfigOptions,
	processHandler: ProcessHandler
): ContentProvider | null {
	if (options.prompterSource === 'mock') {
		return new MockContentProvider(log, store)
	}

	if (options.prompterSource === 'liveStatusGateway') {
		const url =
			options.liveStatusGatewayUrl ||
			`ws://${options.liveStatusGatewayHost || options.coreHost}:${options.liveStatusGatewayPort}/`
		return new LiveStatusGatewayProvider(log, store, url)
	}

	if (options.noCore) {
		return null
	}

	return new SofieDDPProvider(log, store, options, processHandler)
}
