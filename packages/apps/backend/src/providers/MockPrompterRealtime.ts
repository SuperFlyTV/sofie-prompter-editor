import { PartId, RundownPlaylistId, ScriptContents } from '@sofie-prompter-editor/shared-model'
import { IPrompterRealtime } from './IPrompterRealtime.js'

export class MockPrompterRealtime implements IPrompterRealtime {
	subscribeToPlaylist(_playlistId: RundownPlaylistId): void {
		// no-op
	}

	unsubscribeFromPlaylistIfNoOneIsListening(_playlistId: RundownPlaylistId, _subscriberCount: number): void {
		// no-op
	}

	getSubscribedPlaylists(): RundownPlaylistId[] {
		return []
	}

	saveEditedScript(_partId: PartId, _script: ScriptContents): void {
		// no-op: nothing to persist without Sofie Core
	}
}
