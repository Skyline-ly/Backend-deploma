const idString = (value) => String(value?._id ?? value ?? "");

export function getVariantImage(product, variant) {
  if (variant?.image?.url) return variant.image;

  const options = product?.options || [];
  const combination = variant?.combination || [];

  for (const option of options) {
    const selectedValue = combination.find(
      (entry) => idString(entry.attribute) === idString(option.attribute)
    )?.value;
    const image = (option.values || []).find(
      (value) => value.value === selectedValue && value.image?.url
    )?.image;

    if (image) return image;
  }

  for (const option of options) {
    const image = (option.values || []).find((value) => value.image?.url)?.image;
    if (image) return image;
  }

  return null;
}
