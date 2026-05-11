import { action, makeObservable, observable } from 'mobx'
import isEqual from 'lodash.isequal'
import { PartId, PartScriptWithPackageInfo } from '@sofie-prompter-editor/shared-model'

interface LocalScriptEdit {
	editedScriptContents: string
	replacesContentHash: string
}

export class PartScriptStore {
	public readonly partScripts = observable.map<PartId, PartScriptWithPackageInfo>()

	private readonly localScriptEdits = new Map<PartId, LocalScriptEdit>()

	constructor() {
		makeObservable(this, {
			upsertPartScript: action,
			removePartScript: action,
			updateScript: action,
		})
	}

	upsertPartScript(partScript: PartScriptWithPackageInfo) {
		const partId = partScript._id
		let merged = partScript
		const localScript = this.localScriptEdits.get(partId)
		if (
			localScript &&
			localScript.replacesContentHash === partScript.scriptPackageInfo.contentVersionHash
		) {
			merged = {
				...partScript,
				editedScriptContents: localScript.editedScriptContents,
			}
		}

		if (!isEqual(this.partScripts.get(partId), merged)) {
			this.partScripts.set(partId, merged)
		}
	}

	removePartScript(partId: PartId) {
		if (this.partScripts.has(partId)) {
			this.partScripts.delete(partId)
			this.localScriptEdits.delete(partId)
		}
	}

	/**
	 * User has made a script edit
	 */
	updateScript(id: PartId, scriptContents: string) {
		const partScript = this.partScripts.get(id)
		if (!partScript) throw new Error('Not found')

		this.localScriptEdits.set(id, {
			editedScriptContents: scriptContents,
			replacesContentHash: partScript.scriptPackageInfo.contentVersionHash,
		})

		this.partScripts.set(id, {
			...partScript,
			editedScriptContents: scriptContents,
		})
	}
}
