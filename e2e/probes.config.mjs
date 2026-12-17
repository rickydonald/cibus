import base from "../playwright.config.mjs";
export default {...base,testDir:".",testMatch:"integrity-probes.mjs",timeout:18000};
