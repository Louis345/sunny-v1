export type WardrobeContentQa =
  | { status: "candidate" }
  | { status: "rejected"; reason: string }
  | { status: "approved" };

export type WardrobeSilhouetteTemplate<TOutfitId extends string = string> = {
  id: string;
  outfitId: TOutfitId;
  icon: string;
  compatibility:
    | { kind: "universal" }
    | { kind: "approved_body_profiles"; bodyProfileIds: readonly string[] };
  qa:
    | Exclude<WardrobeContentQa, { status: "approved" }>
    | {
        status: "approved";
        approvedBodyProfileIds: readonly string[];
      };
};

export type WardrobeMaterialVariant = {
  tint: string;
  /** A pattern drawn in code over the fabric (kimonoGarment.ts); the tint is the fallback where it is not drawn. */
  print?: "sakura" | "wave";
};

export type WardrobeGarmentVariant = {
  id: string;
  templateId: string;
  name: string;
  /** Optional: the store reads every price from the item ledger, so a variant need not carry one. */
  price?: number;
  styleTags: readonly string[];
  material: WardrobeMaterialVariant;
  qa: WardrobeContentQa;
  /** Narrows the template's bodies to those this variant's review shows fitting; it can never widen them. */
  fitsOn?: readonly string[];
};

export type WardrobeVariantCatalogItem<TOutfitId extends string = string> = {
  id: string;
  templateId: string;
  name: string;
  icon: string;
  price: number;
  styleTags: readonly string[];
  asset: {
    kind: "outfit";
    outfitId: TOutfitId;
    fit: "skinned_xwear";
    materialVariant: WardrobeMaterialVariant & { id: string };
  };
  compatibility: WardrobeSilhouetteTemplate["compatibility"];
};

export function createWardrobeVariantCatalog<const TOutfitId extends string>(input: {
  templates: readonly WardrobeSilhouetteTemplate<TOutfitId>[];
  variants: readonly WardrobeGarmentVariant[];
}): WardrobeVariantCatalogItem<TOutfitId>[] {
  const approvedTemplates = new Map(
    input.templates
      .filter((template) => template.qa.status === "approved")
      .map((template) => [template.id, template] as const),
  );

  return input.variants.flatMap((variant) => {
    if (variant.qa.status !== "approved") return [];

    const template = approvedTemplates.get(variant.templateId);
    if (!template) return [];

    return [
      {
        id: variant.id,
        templateId: template.id,
        name: variant.name,
        icon: template.icon,
        price: variant.price ?? 0,
        styleTags: variant.styleTags,
        asset: {
          kind: "outfit" as const,
          outfitId: template.outfitId,
          fit: "skinned_xwear" as const,
          materialVariant: {
            id: variant.id,
            ...variant.material,
          },
        },
        compatibility: variant.fitsOn && template.compatibility.kind === "approved_body_profiles"
          ? { kind: "approved_body_profiles" as const, bodyProfileIds: template.compatibility.bodyProfileIds.filter(id => variant.fitsOn!.includes(id)) }
          : template.compatibility,
      },
    ];
  });
}
