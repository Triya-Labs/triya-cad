import { CadObject } from './CadObject.js';

/**
 * The objects that refer to an entry, by the entry's key. Each owner is listed under one key, with
 * the assignment that gives it the entry; a key's owners keep the order they were listed in.
 *
 * The owners are map keys, not holder objects in a set: a read lists every entity under its layer
 * and linetype, and each holder was an object to make and hash (M10-01 part 4b).
 */
export class CadObjectReferenceHandler<TKey, TValue> {
	private readonly _references = new Map<TKey, Map<CadObject, (value: TValue) => void>>();
	/** The key each owner is listed under. */
	private readonly _keyByOwner = new Map<CadObject, TKey>();

	addReference(key: TKey, owner: CadObject, assignTo: (value: TValue) => void): void {
		if (this._keyByOwner.has(owner)) {
			const previous = this._keyByOwner.get(owner) as TKey;
			const listed = this._references.get(previous);
			if (previous === key) {
				// Referred to the same entry again (a read sets an entity's layer as the document
				// takes it and again as its template is built): only the assignment changes.
				if (listed?.has(owner)) listed.set(owner, assignTo);
				return;
			}
			// Listed under its key alone, so only that key's owners are searched.
			if (listed?.delete(owner) && listed.size === 0) this._references.delete(previous);
		}
		let owners = this._references.get(key);
		if (!owners) {
			owners = new Map<CadObject, (value: TValue) => void>();
			this._references.set(key, owners);
		}
		owners.set(owner, assignTo);
		this._keyByOwner.set(owner, key);
	}

	removeReference(key: TKey, owner: CadObject): void {
		const owners = this._references.get(key);
		if (!this._keyByOwner.has(owner) || !owners) return;
		owners.delete(owner);
		this._keyByOwner.delete(owner);
		if (owners.size === 0) this._references.delete(key);
	}

	changeKey(current: TKey, next: TKey): void {
		const owners = this._references.get(current);
		if (!owners) return;
		this._references.delete(current);
		this._references.set(next, owners);
		for (const owner of owners.keys()) this._keyByOwner.set(owner, next);
	}

	getReferences(key: TKey): Iterable<CadObject> {
		const owners = this._references.get(key);
		return owners ? [...owners.keys()] : [];
	}

	assignAndRemove(key: TKey, value: TValue): void {
		const owners = this._references.get(key);
		if (!owners) return;
		this._references.delete(key);
		for (const [owner, assignTo] of owners) {
			this._keyByOwner.delete(owner);
			assignTo(value);
		}
	}
}
