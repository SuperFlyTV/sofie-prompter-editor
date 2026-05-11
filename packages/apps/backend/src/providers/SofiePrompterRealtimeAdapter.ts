import { PartId, RundownPlaylistId, ScriptContents } from '@sofie-prompter-editor/shared-model'
import { SofieCoreConnection } from '../sofie-core-connection/SofieCoreConnection.js'
import { SofieScriptPersistence } from './SofieScriptPersistence.js'
import { IPrompterRealtime } from './IPrompterRealtime.js'

export class SofiePrompterRealtimeAdapter implements IPrompterRealtime {
	constructor(
		private readonly connection: SofieCoreConnection,
		private readonly scriptPersistence: SofieScriptPersistence
	) {}

	subscribeToPlaylist(playlistId: RundownPlaylistId): void {
		this.connection.subscribeToPlaylist(playlistId)
	}

	unsubscribeFromPlaylistIfNoOneIsListening(playlistId: RundownPlaylistId, subscriberCount: number): void {
		this.connection.unsubscribeFromPlaylistIfNoOneIsListening(playlistId, subscriberCount)
	}

	getSubscribedPlaylists(): RundownPlaylistId[] {
		return this.connection.getSubscribedPlaylists()
	}

	saveEditedScript(partId: PartId, script: ScriptContents): void {
		this.scriptPersistence.saveEditedScript(partId, script)
	}
}
