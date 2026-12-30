import { createPortfolioChunks } from "../src/chat/portfolio/chunks.js";
import { loadPortfolio } from "../src/chat/portfolio/content.js";

const portfolio = loadPortfolio();
const chunks = createPortfolioChunks(portfolio);

console.log(
  `Portfolio content is valid: ${portfolio.items.length} items, ${chunks.length} localized chunks.`,
);
