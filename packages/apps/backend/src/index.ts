import { DEFAULT_DEV_API_PORT } from '@sofie-prompter-editor/shared-lib'
import { ApiServer } from './api-server/ApiServer.js'
import { LoggerInstance, initializeLogger, isLogLevel, setLogLevel, setupLogger } from './lib/logger.js'
import { Store } from './data-stores/Store.js'
import { getConfigOptions } from './lib/config.js'
import { ProcessHandler } from './lib/ProcessHandler.js'
import { createContentProvider } from './providers/createContentProvider.js'

const loggerConfig = {}

initializeLogger(loggerConfig)
const log: LoggerInstance = setupLogger(loggerConfig, 'backend')

try {
	const options = await getConfigOptions()
	if (options.logLevel && isLogLevel(options.logLevel)) setLogLevel(options.logLevel)

	log.info('Options:')
	log.info(JSON.stringify(options))

	log.info('Initializing backend...')

	const processHandler = new ProcessHandler(log)
	processHandler.init(options)

	const store = new Store()

	const contentProvider = createContentProvider(log, store, options, processHandler)

	if (contentProvider) {
		contentProvider.on('connected', () => {
			log.info('Connected to Core')
			store.systemStatus.updateStatus({
				connectedToCore: true,
			})
		})
		contentProvider.on('disconnected', () => {
			log.warn('Disconnected from Core!')
			store.systemStatus.updateStatus({
				connectedToCore: false,
			})
		})
		await contentProvider.init()
	}

	if (!contentProvider && options.noCore) {
		log.info('No content provider (noCore=true and prompterSource=sofie)')
	}

	const realtime = contentProvider?.getRealtime()
	const httpAPI = new ApiServer(log, DEFAULT_DEV_API_PORT, store, realtime)

	httpAPI.on('connection', () => {
		log.info('new connection!')
	})

	await httpAPI.initialized

	log.info('Backend initialized')
} catch (err: any) {
	log.error(`Error during init`)
	log.error(err)
	log.error(err.stack)
}
