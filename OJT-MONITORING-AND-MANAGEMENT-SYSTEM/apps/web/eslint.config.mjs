import { dirname } from "path";
import { fileURLToPath } from "url";
import { FlatCompat } from "@eslint/eslintrc";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const compat = new FlatCompat({
  baseDirectory: __dirname,
});

const eslintConfig = [
  {
    ignores: [".next/**", "out/**", "build/**", "next-env.d.ts", "*.mjs", "node_modules/**"],
  },
  ...compat.extends("next/core-web-vitals", "next/typescript"),
  {
    rules: {
      "@typescript-eslint/no-explicit-any": "warn",
      "@typescript-eslint/no-empty-object-type": "warn",
      "@typescript-eslint/no-unused-vars": [
        "warn",
        {
          argsIgnorePattern: "^_",
          varsIgnorePattern: "^_",
          caughtErrorsIgnorePattern: "^_",
        },
      ],
      "@typescript-eslint/triple-slash-reference": "off",
      // A `${x}` inside plain quotes prints literally; it needs backticks.
      "no-template-curly-in-string": "error",
      // HTML entities are only decoded in JSX text, so inside a JS string they show on screen.
      "no-restricted-syntax": [
        "error",
        {
          selector: ":not(JSXAttribute) > Literal[value=/&(amp|lt|gt|quot|apos|nbsp);/]",
          message: "HTML entities are not decoded in JS strings; write the character itself.",
        },
      ],
    },
  },
];

export default eslintConfig;
