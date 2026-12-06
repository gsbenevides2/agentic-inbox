// Copyright (c) 2026 Cloudflare, Inc.
// Licensed under the Apache 2.0 license found in the LICENSE file or at:
//     https://opensource.org/licenses/Apache-2.0

import { useCallback, useMemo, useRef, useState } from "react";

/**
 * Seleção múltipla de linhas de uma lista. `ids` deve estar na ordem exibida,
 * para que shift+clique selecione o intervalo entre a última linha tocada e a atual.
 */
export function useEmailSelection(ids: string[]) {
	const [selected, setSelected] = useState<ReadonlySet<string>>(() => new Set());
	const anchorRef = useRef<number | null>(null);

	const selectedIds = useMemo(() => ids.filter((id) => selected.has(id)), [ids, selected]);

	const toggle = useCallback(
		(index: number, extendRange: boolean) => {
			const id = ids[index];
			if (!id) return;
			setSelected((prev) => {
				const next = new Set(prev);
				const anchor = anchorRef.current;
				if (extendRange && anchor !== null && anchor < ids.length) {
					const turnOn = !prev.has(id);
					const [lo, hi] = anchor < index ? [anchor, index] : [index, anchor];
					for (let i = lo; i <= hi; i++) {
						if (turnOn) next.add(ids[i]);
						else next.delete(ids[i]);
					}
				} else if (next.has(id)) {
					next.delete(id);
				} else {
					next.add(id);
				}
				return next;
			});
			anchorRef.current = index;
		},
		[ids],
	);

	const clear = useCallback(() => {
		setSelected(new Set());
		anchorRef.current = null;
	}, []);

	const allSelected = ids.length > 0 && selectedIds.length === ids.length;

	const toggleAll = useCallback(() => {
		if (allSelected) clear();
		else setSelected(new Set(ids));
	}, [allSelected, clear, ids]);

	return {
		selectedIds,
		count: selectedIds.length,
		allSelected,
		isSelected: (id: string) => selected.has(id),
		toggle,
		toggleAll,
		clear,
	};
}
