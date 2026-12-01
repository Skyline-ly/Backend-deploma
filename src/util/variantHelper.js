export const createSlug = (text) => {
  return text
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
};

export const createCombinationKey = (combination) => {
  return combination
    .map((item) => {
      const code = item.attributeCode || item.attribute?.toString() || "";
      return `${code}:${createSlug(item.value)}`;
    })
    .sort()
    .join("|");
};

export const generateCombinations = (options) => {
  if (!options || options.length === 0) return [];

  const result = [];

  const helper = (index, current) => {
    if (index === options.length) {
      result.push([...current]);
      return;
    }

    const option = options[index];
    for (const val of option.values) {
      current.push({
        attribute: option.attribute,
        value: val.value,
        optionValueId: val._id,
      });
      helper(index + 1, current);
      current.pop();
    }
  };

  helper(0, []);
  return result;
};