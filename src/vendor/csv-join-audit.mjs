function columnIndexes(table, pairs, side) {
  if (!Array.isArray(table?.headers) || !Array.isArray(table?.rows)) {
    throw new TypeError('Each input must be a parsed CSV table.');
  }

  const columns = new Map();
  for (const [index, name] of table.headers.entries()) {
    if (typeof name !== 'string' || !name.trim() || columns.has(name)) {
      throw new Error('CSV column names must be nonblank and unique.');
    }
    columns.set(name, index);
  }

  const indexes = Array.from(pairs, pair => columns.get(pair?.[side]));
  if (indexes.includes(undefined)) {
    throw new Error('Choose a column from each CSV file for every key pair.');
  }
  if (new Set(indexes).size !== indexes.length) {
    throw new Error('Use each key column only once per CSV file.');
  }
  return indexes;
}

function countRows(table, indexes, groups, countField) {
  let blankRows = 0;
  for (const row of table.rows) {
    if (!Array.isArray(row) || row.length !== table.headers.length) {
      throw new Error('Each data row must match its CSV header.');
    }

    const values = indexes.map(index => row[index]);
    if (values.some(value => typeof value !== 'string')) {
      throw new Error('Each key value must be text.');
    }
    if (values.some(value => !value.trim())) {
      blankRows += 1;
      continue;
    }

    // Encode the full string tuple so embedded delimiters cannot collide.
    const identity = JSON.stringify(values);
    let group = groups.get(identity);
    if (!group) {
      group = { values, leftRows: 0, rightRows: 0, matchedRows: 0 };
      groups.set(identity, group);
    }
    group[countField] += 1;
  }
  return blankRows;
}

export function auditCSVJoin(leftTable, rightTable, pairs) {
  if (!Array.isArray(pairs) || pairs.length < 1 || pairs.length > 3) {
    throw new Error('Choose one to three key column pairs.');
  }

  const leftIndexes = columnIndexes(leftTable, pairs, 'left');
  const rightIndexes = columnIndexes(rightTable, pairs, 'right');
  const groups = new Map();
  const leftBlank = countRows(leftTable, leftIndexes, groups, 'leftRows');
  const rightBlank = countRows(rightTable, rightIndexes, groups, 'rightRows');
  const keys = {
    matched: 0, leftOnly: 0, rightOnly: 0, duplicateLeft: 0, duplicateRight: 0, manyToMany: 0,
  };
  let leftUnmatched = leftBlank;
  let rightUnmatched = rightBlank;
  let inner = 0;

  for (const group of groups.values()) {
    const { leftRows, rightRows } = group;
    if (leftRows > 1) keys.duplicateLeft += 1;
    if (rightRows > 1) keys.duplicateRight += 1;

    group.matchedRows = leftRows * rightRows;
    inner += group.matchedRows;
    if (group.matchedRows > 0) {
      keys.matched += 1;
      if (leftRows > 1 && rightRows > 1) keys.manyToMany += 1;
    } else if (leftRows > 0) {
      keys.leftOnly += 1;
      leftUnmatched += leftRows;
    } else {
      keys.rightOnly += 1;
      rightUnmatched += rightRows;
    }
  }

  return {
    rows: {
      left: leftTable.rows.length, right: rightTable.rows.length,
      leftBlank, rightBlank, leftUnmatched, rightUnmatched,
    },
    keys,
    projected: {
      inner, left: inner + leftUnmatched, right: inner + rightUnmatched,
      full: inner + leftUnmatched + rightUnmatched,
    },
    groups: [...groups.values()],
  };
}
