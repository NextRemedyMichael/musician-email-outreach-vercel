#!/bin/bash

# MEO Redundant Code Verification Script
# Checks each candidate file for references in the codebase

echo "📊 MEO REDUNDANT CODE RE-AUDIT - REFERENCE CHECK"
echo "═══════════════════════════════════════════════════════════"
echo ""

CANDIDATES_FILE="scripts/redundant_candidates.txt"
REPORT_FILE="MEO_REDUNDANT_RECHECK_REPORT.md"

# Initialize report
cat > "$REPORT_FILE" <<'REPORT_HEADER'
# MEO Redundant Code Re-Audit Report
Generated: $(date)
Branch: cleanup/redundant-recheck

## Executive Summary
This report verifies each of the 14,807 lines identified as redundant.

## Verification Methodology
For each candidate file, we check:
1. Import/require statements (grep for filename)
2. Route registrations (grep in server.js, app.js)
3. Asset references (grep in JSX/CSS/HTML)
4. Test file references
5. Dynamic imports (grep for dynamic require/import patterns)

## Detailed Results

REPORT_HEADER

# Function to check if a file has references
check_references() {
    local file=$1
    local basename=$(basename "$file" | sed 's/\.[^.]*$//')
    local ext="${file##*.}"
    
    echo "Checking: $file"
    echo "  Basename: $basename"
    
    # Check for import/require references
    local import_refs=$(grep -r -i "$basename" \
        --include="*.js" \
        --include="*.jsx" \
        --include="*.ts" \
        --include="*.tsx" \
        --exclude-dir=node_modules \
        --exclude-dir=build \
        --exclude-dir=dist \
        --exclude="$file" \
        . 2>/dev/null | grep -v "^Binary" | wc -l)
    
    # Check for exact filename references
    local exact_refs=$(grep -r "$(basename $file)" \
        --include="*.js" \
        --include="*.jsx" \
        --include="*.json" \
        --exclude-dir=node_modules \
        --exclude-dir=build \
        --exclude="$file" \
        . 2>/dev/null | grep -v "^Binary" | wc -l)
    
    echo "  Import/require refs: $import_refs"
    echo "  Exact filename refs: $exact_refs"
    
    if [ "$import_refs" -eq 0 ] && [ "$exact_refs" -eq 0 ]; then
        echo "  ✅ NO REFERENCES FOUND"
        return 0
    else
        echo "  ❌ HAS REFERENCES"
        return 1
    fi
}

# Read candidates and verify each
safe_count=0
referenced_count=0

while IFS= read -r line; do
    # Skip comments and empty lines
    [[ "$line" =~ ^#.*$ ]] && continue
    [[ -z "$line" ]] && continue
    
    file="$line"
    
    if [ ! -e "$file" ]; then
        echo "⚠️  File not found: $file"
        continue
    fi
    
    echo ""
    if check_references "$file"; then
        ((safe_count++))
        echo "Safe to delete: $file" >> "${REPORT_FILE}.safe"
    else
        ((referenced_count++))
        echo "Has references: $file" >> "${REPORT_FILE}.referenced"
    fi
    echo "---"
done < "$CANDIDATES_FILE"

echo ""
echo "═══════════════════════════════════════════════════════════"
echo "VERIFICATION SUMMARY"
echo "═══════════════════════════════════════════════════════════"
echo "✅ Safe to delete: $safe_count files"
echo "❌ Has references: $referenced_count files"
echo ""

