#!/bin/bash
cd "$(dirname "$0")"

echo "=================================================="
echo "   The Accountant App - Data Wipe Tool"
echo "=================================================="
echo ""

# Confirm before proceeding
read -p "Are you sure you want to completely delete all user data? (y/N) " -n 1 -r
echo ""
if [[ ! $REPLY =~ ^[Yy]$ ]]
then
    echo "Cleanup cancelled."
    exit 1
fi

echo "Wiping user data..."

# Clear backend/users.json
echo "{}" > backend/users.json
echo "- Reset backend/users.json"

# Reset users_credentials.csv
mkdir -p invoices/users
echo "Username,Password" > invoices/users/users_credentials.csv
echo "- Reset invoices/users/users_credentials.csv"

# Delete created_invoices_*.json, parsed_data_*.json, ksef_sync_*.json, settings_*.json, custom_partners_*.json, payment_status_*.json
rm -f backend/created_invoices_*.json
rm -f backend/parsed_data_*.json
rm -f backend/ksef_sync_*.json
rm -f backend/settings_*.json
rm -f backend/custom_partners_*.json
rm -f backend/payment_status_*.json
echo "- Wiped backend JSON databases"

# Clear backend/data directory
rm -rf backend/data
echo "- Cleared backend/data directory"

# Clear folders under invoices/users/ except users_credentials.csv
find invoices/users/ -mindepth 1 -not -name "users_credentials.csv" -exec rm -rf {} + 2>/dev/null
echo "- Cleared invoices/users subfolders"

echo ""
echo "All user data successfully wiped."
echo "=================================================="
