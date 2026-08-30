import { ACTIVITY_TAGS, COMPANIONS, PLACE_FLAGS } from "@wayfare/contracts";

/**
 * §8 R-03: JSON Schema every rule file is validated against in CI. A rule file
 * is an array of rule objects.
 */
export const ruleFileSchema: Record<string, unknown> = {
  $schema: "http://json-schema.org/draft-07/schema#",
  $id: "https://wayfare/schemas/rule-file.json",
  type: "array",
  items: { $ref: "#/$defs/rule" },
  $defs: {
    priority: { enum: ["critical", "recommended", "optional"] },
    category: {
      enum: [
        "documents",
        "clothing",
        "electronics",
        "health",
        "gear",
        "other",
      ],
    },
    condition: {
      type: "object",
      additionalProperties: false,
      minProperties: 1,
      properties: {
        activityTags: {
          type: "object",
          additionalProperties: false,
          properties: {
            includesAny: { type: "array", items: { enum: [...ACTIVITY_TAGS] } },
            includesAll: { type: "array", items: { enum: [...ACTIVITY_TAGS] } },
          },
        },
        placeFlags: {
          type: "object",
          additionalProperties: false,
          properties: {
            includesAny: { type: "array", items: { enum: [...PLACE_FLAGS] } },
            includesAll: { type: "array", items: { enum: [...PLACE_FLAGS] } },
          },
        },
        companions: {
          type: "object",
          additionalProperties: false,
          properties: {
            includesAny: { type: "array", items: { enum: [...COMPANIONS] } },
            includesAll: { type: "array", items: { enum: [...COMPANIONS] } },
          },
        },
        countryCode: {
          type: "object",
          additionalProperties: false,
          properties: {
            in: { type: "array", items: { type: "string", pattern: "^[A-Z]{2}$" } },
            notIn: { type: "array", items: { type: "string", pattern: "^[A-Z]{2}$" } },
          },
        },
        month: {
          type: "object",
          additionalProperties: false,
          properties: {
            in: { type: "array", items: { type: "integer", minimum: 1, maximum: 12 } },
          },
        },
        avgTempC: {
          type: "object",
          additionalProperties: false,
          properties: {
            lt: { type: "number" },
            gt: { type: "number" },
            between: {
              type: "array",
              items: { type: "number" },
              minItems: 2,
              maxItems: 2,
            },
          },
        },
        precipitationMm: {
          type: "object",
          additionalProperties: false,
          properties: { gt: { type: "number" }, lt: { type: "number" } },
        },
        tripDays: {
          type: "object",
          additionalProperties: false,
          properties: { lt: { type: "integer" }, gt: { type: "integer" } },
        },
        plugMismatch: {
          type: "object",
          additionalProperties: false,
          properties: { isTrue: { type: "boolean" } },
        },
      },
    },
    whenClause: {
      type: "object",
      additionalProperties: false,
      minProperties: 1,
      properties: {
        all: { type: "array", items: { $ref: "#/$defs/node" } },
        any: { type: "array", items: { $ref: "#/$defs/node" } },
        not: { $ref: "#/$defs/node" },
      },
    },
    node: {
      oneOf: [{ $ref: "#/$defs/condition" }, { $ref: "#/$defs/whenClause" }],
    },
    ruleItem: {
      type: "object",
      additionalProperties: false,
      required: ["labelKey", "reasonKey"],
      properties: {
        labelKey: { type: "string", pattern: "^item\\.[a-z0-9_]+$" },
        reasonKey: { type: "string", pattern: "^reason\\.[a-z0-9_]+$" },
        priority: { $ref: "#/$defs/priority" },
        category: { $ref: "#/$defs/category" },
      },
    },
    rule: {
      type: "object",
      additionalProperties: false,
      required: ["id", "priority", "category", "when", "items"],
      properties: {
        id: { type: "string", pattern: "^[a-z0-9_]+$" },
        priority: { $ref: "#/$defs/priority" },
        category: { $ref: "#/$defs/category" },
        when: { $ref: "#/$defs/whenClause" },
        items: { type: "array", minItems: 1, items: { $ref: "#/$defs/ruleItem" } },
      },
    },
  },
};
