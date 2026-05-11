import { IReactionDisposer, action, autorun, makeObservable, observable, runInAction } from 'mobx'
import isEqual from 'lodash.isequal'
import { Part, PartId } from '@sofie-prompter-editor/shared-model'
import { PartScriptStore } from './PartScriptStore.js'

export class PartStore {
	public readonly parts = observable.map<PartId, Part>()

	private readonly baseParts = observable.map<PartId, Part>()
	private readonly mergeDisposer: IReactionDisposer

	constructor(private readonly partScripts: PartScriptStore) {
		makeObservable(this, {
			upsertBasePart: action,
			removeBasePart: action,
		})

		this.mergeDisposer = autorun(() => {
			for (const [partId, base] of this.baseParts) {
				const partScript = this.partScripts.partScripts.get(partId)
				const fullPart: Part = { ...base }
				if (partScript) {
					fullPart.scriptContents = partScript.scriptContents
					fullPart.editedScriptContents = partScript.editedScriptContents
					fullPart.scriptPackageInfo = partScript.scriptPackageInfo
				}
				if (!isEqual(this.parts.get(partId), fullPart)) {
					runInAction(() => {
						this.parts.set(partId, fullPart)
					})
				}
			}
			const toRemove: PartId[] = []
			for (const partId of this.parts.keys()) {
				if (!this.baseParts.has(partId)) {
					toRemove.push(partId)
				}
			}
			if (toRemove.length) {
				runInAction(() => {
					for (const partId of toRemove) {
						this.parts.delete(partId)
					}
				})
			}
		})
	}

	upsertBasePart(part: Part) {
		this.baseParts.set(part._id, part)
	}

	removeBasePart(partId: PartId) {
		this.baseParts.delete(partId)
	}

	dispose() {
		this.mergeDisposer()
	}
}
