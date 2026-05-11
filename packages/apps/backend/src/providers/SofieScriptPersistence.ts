import { CoreConnection, ProtectedString } from '@sofie-automation/server-core-integration'
import { AnyProtectedString, PartId, ScriptContents } from '@sofie-prompter-editor/shared-model'
import { removeMarkdownish, stringifyError } from '@sofie-prompter-editor/shared-lib'
import { LoggerInstance } from '../lib/logger.js'
import { Store } from '../data-stores/Store.js'
import { ExpectedPackageId } from '../sofie-core-connection/CoreDataTypes/Ids.js'
import { PROMPTER_PACKAGE_INFO_TYPE } from '../sofie-core-connection/CoreDataTypes/PackageInfo.js'
import { ScriptPackageInfoPayload } from '../sofie-core-connection/ScriptPackageInfoPayload.js'

export type { ScriptPackageInfoPayload }

interface ScriptSavingState {
	originalScript: string
	pendingScript: string
	contentVersionHash: string
}

export class SofieScriptPersistence {
	#runningAndPendingEditedScripts = new Map<ExpectedPackageId, { pending: ScriptSavingState | null }>()

	constructor(
		private readonly log: LoggerInstance,
		private readonly core: CoreConnection,
		private readonly store: Store
	) {}

	saveEditedScript(partId: PartId, script: ScriptContents): void {
		const storedPart = this.store.parts.parts.get(partId)
		if (!storedPart) throw new Error(`Part "${partId}" does not exist`)

		const storedPackageInfo = storedPart.scriptPackageInfo
		if (!storedPackageInfo) throw new Error(`Part "${partId}" is not editable`)

		const packageId: ExpectedPackageId = this.convertId(storedPackageInfo.packageId)
		const saveInfo: ScriptSavingState = {
			originalScript: storedPart.scriptContents,
			pendingScript: script,
			contentVersionHash: storedPackageInfo.contentVersionHash,
		}

		const runningState = this.#runningAndPendingEditedScripts.get(packageId)
		if (runningState) {
			runningState.pending = saveInfo
			return
		}

		this.#runningAndPendingEditedScripts.set(packageId, { pending: null })
		this.#performSaveEditedScript(packageId, saveInfo)
	}

	#performSaveEditedScript(packageId: ExpectedPackageId, saveInfo: ScriptSavingState): void {
		const payload: ScriptPackageInfoPayload = {
			originalScript: saveInfo.originalScript,
			modifiedScriptMarkdown: saveInfo.pendingScript,
			modifiedScriptSimple: removeMarkdownish(saveInfo.pendingScript),
			modified: Date.now(),
		}

		this.core.coreMethods
			.updatePackageInfo(
				PROMPTER_PACKAGE_INFO_TYPE,
				packageId,
				saveInfo.contentVersionHash,
				payload.modified + '',
				payload
			)
			.catch((err) => {
				this.log.error(`Failed to write PackageInfo back to Sofie: ${stringifyError(err)}`)
			})
			.finally(() => {
				const runState = this.#runningAndPendingEditedScripts.get(packageId)
				if (runState?.pending) {
					const newSaveInfo = runState.pending
					runState.pending = null
					this.#performSaveEditedScript(packageId, newSaveInfo)
				} else {
					this.#runningAndPendingEditedScripts.delete(packageId)
				}
			})
	}

	private convertId<B extends AnyProtectedString, A extends ProtectedString<any>>(id: B): A
	private convertId<A extends ProtectedString<any>, B extends AnyProtectedString>(id: A): B
	private convertId<A, B>(id: A): B {
		return id as any
	}
}
