// server/utils/money.js
//
// Society dues are whole taka (no poisha). Every stored money amount is a
// positive whole number. Decimals are refused at the API (clear 400) and by
// the schema (last line of defence), because JavaScript adds decimals
// inexactly (0.1 + 0.2 = 0.30000000000000004): a ৳333.33 fee would make
// 3 months = 999.9899999 and break the "allocated = amount − advance" check.

export const isWholeTaka = (value) => Number.isSafeInteger(value);

// Mongoose validator for amount fields (0 allowed; `min` handles the floor).
export const wholeTakaValidator = {
  validator: (value) => value == null || Number.isSafeInteger(value),
  message: "Amount must be a whole number of taka (no decimals)",
};
