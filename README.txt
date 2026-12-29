INTELLIGENT INVENTORY, DEMAND FORECASTING AND SUPPLY CHAIN OPTIMIZATION FOR MSMEs

START HERE
  Website ........ open website/index.html in Chrome, Edge or Firefox (no install, works offline)
  Report ......... reports/MSME_Management_Report.pdf
  Excel planner .. reports/MSME_Inventory_Planner.xlsx (blue cells are editable)

IMPORTANT: all data here is SYNTHETIC SAMPLE DATA. Do not act on these figures.

USE YOUR OWN DATA
  Website: "Your data" tab, select products.csv, sales.csv, suppliers.csv, purchase_orders.csv together.
           The files in data/ show the format.
  Regenerate the PDF and Excel: replace the files in data/, then run
      node scripts/run_analysis.js
      python scripts/make_reports.py        (needs: pip install openpyxl reportlab)
  Note: the report heading and Summary sheet say "SAMPLE DATA"; edit make_reports.py once you use real data.
        run_analysis.js also replaces the website's built-in data (website/data.js).
  Do NOT run make_sample_data.py after adding your data: it overwrites data/.

METHOD
  Forecast    Best of moving average, exponential smoothing, damped trend, seasonal; chosen per product.
  Safety      z * sqrt(leadtime*error^2 + demand^2*leadtime_sd^2); service A 97.5%, B 95%, C 90%.
  Reorder     point = demand*leadtime + safety. Qty = max(MOQ, point - (on hand + on order) + EOQ).
  Class       ABC = sales value; XYZ = forecast error.
  Assumptions Rs 500 per order, 24% yearly holding cost. Change to your own.

LIMITS
  Weekly data; does not model promotions, festivals that move dates, perishability or shared truck loads.
