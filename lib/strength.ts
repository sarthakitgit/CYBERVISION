import { zxcvbn, zxcvbnOptions } from "@zxcvbn-ts/core";
import { dictionary, translations } from "@zxcvbn-ts/language-en";
import {
  adjacencyGraphs,
  dictionary as common,
} from "@zxcvbn-ts/language-common";
zxcvbnOptions.setOptions({
  translations,
  graphs: adjacencyGraphs,
  dictionary: { ...common, ...dictionary },
  maxLength: 128,
});
export function evaluate(value: string) {
  const result = zxcvbn(value);
  return {
    score: result.score,
    advice: [result.feedback.warning, ...result.feedback.suggestions]
      .filter(Boolean)
      .join(" "),
  };
}
