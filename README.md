# BullCallCalc Pro

A minimal, installable PWA for analyzing bull call spreads with Black-Scholes greeks and a clean payoff chart. Ready for GitHub Pages.

## Features
- Inputs: Spot, days to expiry, IV, strikes, premiums, risk-free rate, dividend yield, multiplier
- Outputs: Net debit, max loss, max gain, breakeven, reward-to-risk, leverage
- Theoretical: BS call values per leg and spread, diff vs paid
- Greeks: Delta, Gamma, Vega per 1 percent, Theta per day, Rho for each leg and combined
- Probabilities: Above floor, breakeven, and ceiling under lognormal risk-neutral assumption
- Chart: Payoff at expiry with strikes and breakeven. Optional theoretical value curve today
- History: Local storage with one-click reload
- Export: Save chart as PNG
- PWA: Offline, Add to Home Screen

## Deploy on GitHub Pages
1. Create a public repo named `bullcallcalc-pro`.
2. Copy all files in this folder to the repo root.
3. Commit and push.
4. In repo Settings → Pages, set Source to **Deploy from a branch**, Branch `main` and **/root**. Save.
5. Visit `https://<your-username>.github.io/bullcallcalc-pro/`.

You can rename the repo. Pages serves from repo root. All paths are relative, so it works out of the box.
