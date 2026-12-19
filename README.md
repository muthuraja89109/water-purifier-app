# Water Purifier Store

Android e-commerce app for water purifiers with customer, dealer and admin flows.

## Live links
- Admin panel: https://admin-blue-kappa-19.vercel.app
- Android APK: (Drive link in submission form)

## Stack
- Mobile: Expo / React Native (Android APK via EAS)
- Admin: React + Vite on Vercel
- Backend: Firebase Auth + Firestore, Vercel API routes (Razorpay, push)
- Payments: Razorpay (test mode)
- Maps: OpenStreetMap (Leaflet + Nominatim), free
- Email: EmailJS. Push: Firebase Cloud Messaging via Expo
- Automation: n8n + Groq (captions) + Pollinations (images) + Cloudinary + Instagram Graph API

## Features
- Customer: 54-product catalog, cart, checkout, order history, service booking, profile, push notifications
- Dealer: separate signup, admin approval, wholesale prices, bulk orders
- Admin: orders, dealer approvals, service desk, products, live updates

## Instagram automation
A scheduled n8n workflow runs daily: picks a product, generates a caption
with hashtags, creates an AI image, uploads it to Cloudinary, and publishes to Instagram.

## Notes
- SMS notifications skipped (no free gateway); email and push are implemented.
- Product list in n8n uses a Code node instead of Google Sheets; Pollinations used for free AI images.
- Secrets are kept out of the repo (environment variables / Vercel settings).
