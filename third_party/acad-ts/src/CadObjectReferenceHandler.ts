import { CadObject } from './CadObject.js';

type ReferenceHolder<TKey, TValue> = {
	owner: CadObject;
	assignTo: (value: TValue) => void;
	/** The key the holder is listed under. */
	key: TKey;
};

export class CadObjectReferenceHandler<TKey, TValue> {
	private readonly _references = new Map<TKey, Set<ReferenceHolder<TKey, TValue>>>();
	private readonly _referencesByOwner = new Map<CadObject, ReferenceHolder<TKey, TValue>>();

	addReference(key: TKey, owner: CadObject, assignTo: (value: TValue) => void): void {
		const previous = this._referencesByOwner.get(owner);
		if (previous) {
			// Listed under its key alone, so only that key's holders are searched (a read sets
			// most entities' table references twice, and every key was searched each time).
			const listed = this._references.get(previous.key);
			if (listed?.delete(previous) && listed.size === 0) this._references.delete(previous.key);
		}
		const holder = { owner, assignTo, key };
		const holders = this._references.get(key) ?? new Set<ReferenceHolder<TKey, TValue>>();
		holders.add(holder);
		this._references.set(key, holders);
		this._referencesByOwner.set(owner, holder);
	}

	removeReference(key: TKey, owner: CadObject): void {
		const holder = this._referencesByOwner.get(owner);
		const holders = this._references.get(key);
		if (!holder || !holders) return;
		holders.delete(holder);
		this._referencesByOwner.delete(owner);
		if (holders.size === 0) this._references.delete(key);
	}

	changeKey(current: TKey, next: TKey): void {
		const holders = this._references.get(current);
		if (!holders) return;
		this._references.delete(current);
		this._references.set(next, holders);
		for (const holder of holders) holder.key = next;
	}

	getReferences(key: TKey): Iterable<CadObject> {
		const holders = this._references.get(key);
		return holders ? [...holders].map(holder => holder.owner) : [];
	}

	assignAndRemove(key: TKey, value: TValue): void {
		const holders = this._references.get(key);
		if (!holders) return;
		this._references.delete(key);
		for (const holder of holders) {
			this._referencesByOwner.delete(holder.owner);
			holder.assignTo(value);
		}
	}
}
