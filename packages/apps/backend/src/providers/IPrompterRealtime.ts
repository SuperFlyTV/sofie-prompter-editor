import { PartId, RundownPlaylistId, ScriptContents } from '@sofie-prompter-editor/shared-model'

/**
 * Optional playlist subscription and script persistence used by Feathers services.
 * Sofie implements this; mock/no-core may no-op.
 */
export interface IPrompterRealtime {
	subscribeToPlaylist(playlistId: RundownPlaylistId): void
	unsubscribeFromPlaylistIfNoOneIsListening(playlistId: RundownPlaylistId, subscriberCount: number): void
	getSubscribedPlaylists(): RundownPlaylistId[]
	saveEditedScript(partId: PartId, script: ScriptContents): void
}
