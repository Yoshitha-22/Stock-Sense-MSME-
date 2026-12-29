"""Builds the Excel planner and the PDF management report from reports/results.json."""
import json, pathlib
from openpyxl import Workbook
from openpyxl.styles import Font, PatternFill, Alignment, Border, Side
from openpyxl.formatting.rule import FormulaRule
from openpyxl.utils import get_column_letter as L
from reportlab.lib.pagesizes import A4
from reportlab.lib import colors
from reportlab.lib.styles import getSampleStyleSheet
from reportlab.platypus import SimpleDocTemplate, Paragraph, Table, TableStyle, Spacer, PageBreak
from reportlab.graphics.shapes import Drawing, String
from reportlab.graphics.charts.lineplots import LinePlot

ROOT = pathlib.Path(__file__).resolve().parent.parent
R = json.loads((ROOT/"reports/results.json").read_text()); S = R["summary"]; I = R["items"]
ORDER = {"Stockout risk":0,"Reorder now":1,"Excess":2,"Healthy":3}
I = sorted(I, key=lambda i:(ORDER[i["status"]], i.get("priority",999), -i["revenue"]))

# ---------------- Excel ----------------
wb = Workbook()
F = lambda **k: Font(name="Arial", **k)
HEAD = PatternFill("solid", fgColor="1F3A5F"); INPUT = F(color="0000FF")
def sheet(ws, head, widths):
    ws.append(head)
    for c in ws[ws.max_row]:
        c.font=F(bold=True,color="FFFFFF"); c.fill=HEAD; c.alignment=Alignment(wrap_text=True,vertical="center")
    for k,w in enumerate(widths,1): ws.column_dimensions[L(k)].width=w
def finish(ws, fmts={}, freeze="A2"):
    for row in ws.iter_rows(min_row=2):
        for c in row:
            if c.font.name!="Arial": c.font=F()
            if c.column_letter in fmts: c.number_format=fmts[c.column_letter]
    ws.freeze_panes=freeze; ws.page_setup.orientation="landscape"; ws.page_setup.fitToWidth=1; ws.page_setup.fitToHeight=0
    ws.sheet_properties.pageSetUpPr.fitToPage=True

n=len(I); last=n+1
summ=wb.active; summ.title="Summary"
plan=wb.create_sheet("Reorder Plan"); A=wb.create_sheet("Assumptions")
sheet(A,["Assumption (blue cells are editable)","Value"],[46,16])
for row in [("Ordering cost per purchase order (Rs, assumed)",500),("Annual holding cost rate (assumed)",0.24),
            ("Service z-score, A items (97.5%)",1.96),("Service z-score, B items (95%)",1.6449),("Service z-score, C items (90%)",1.2816)]:
    A.append(row); A.cell(A.max_row,2).font=INPUT
finish(A); A["B3"].number_format="0%"

head=["SKU","Product","Class","Weekly demand forecast","Forecast error (RMSE)","Lead time (weeks)","Lead time std dev (weeks)",
      "On hand","On order","MOQ","Unit cost (Rs)","Unit price (Rs)","Safety stock","Reorder point","Economic order qty",
      "Order qty","Order value (Rs)","Weeks of cover","Sales at risk (Rs)","Excess stock value (Rs)","Status"]
sheet(plan,head,[9,22,7,12,12,10,11,9,9,7,10,10,10,10,10,10,13,9,12,13,15])
for r,i in enumerate(I,2):
    plan.append([i["sku"],i["name"],i["abc"],i["weekly"],i["rmse"],i["ltWeeks"],i["ltSdWeeks"],
      i["onHand"],i["onOrder"],i["moq"],i["cost"],i["price"],
      f'=ROUNDUP(IF(C{r}="A",Assumptions!$B$4,IF(C{r}="B",Assumptions!$B$5,Assumptions!$B$6))*SQRT(F{r}*E{r}^2+D{r}^2*G{r}^2),0)',
      f"=ROUNDUP(D{r}*F{r}+M{r},0)",
      f"=ROUNDUP(SQRT(2*D{r}*52*Assumptions!$B$2/MAX(0.01,K{r}*Assumptions!$B$3)),0)",
      f"=IF(AND(H{r}+I{r}<=N{r},D{r}>0),MAX(J{r},N{r}-H{r}-I{r}+O{r}),0)",
      f"=P{r}*K{r}", f'=IF(D{r}>0,H{r}/D{r},"-")', f"=MAX(0,D{r}*F{r}-H{r}-I{r})*L{r}",
      f"=MAX(0,INT(H{r}-N{r}-O{r}))*K{r}",
      f'=IF(S{r}>0,"Stockout risk",IF(P{r}>0,"Reorder now",IF(INT(H{r}-N{r}-O{r})>0.25*(N{r}+O{r}),"Excess","Healthy")))'])
    for c in "DEFGHIJKL": plan[f"{c}{r}"].font=INPUT
finish(plan,{"D":"#,##0.0","E":"#,##0.0","F":"0.00","G":"0.00","K":"#,##0.00","L":"#,##0","Q":"#,##0","R":"0.0","S":"#,##0","T":"#,##0"},"C2")
plan.auto_filter.ref=f"A1:U{last}"
for text,col in [("Stockout risk","F8C9C4"),("Reorder now","FCE3B0"),("Excess","CFE0F5")]:
    plan.conditional_formatting.add(f"U2:U{last}",FormulaRule(formula=[f'U2="{text}"'],fill=PatternFill("solid",bgColor=col)))

sheet(summ,["Key figure","Value"],[44,20])
rng=lambda c:f"'Reorder Plan'!{c}2:{c}{last}"
for label,val,fmt in [("Products analysed",f"=COUNTA({rng('A')})","0"),
    ("Current stock value (Rs)",f"=SUMPRODUCT({rng('H')},{rng('K')})","#,##0"),
    ("Items at stockout risk",f'=COUNTIF({rng("U")},"Stockout risk")',"0"),
    ("Other items to reorder",f'=COUNTIF({rng("U")},"Reorder now")',"0"),
    ("Items with excess stock",f'=COUNTIF({rng("U")},"Excess")',"0"),
    ("Recommended purchase value (Rs)",f"=SUM({rng('Q')})","#,##0"),
    ("Sales at risk during lead time (Rs)",f"=SUM({rng('S')})","#,##0"),
    ("Cash tied in excess stock (Rs)",f"=SUM({rng('T')})","#,##0")]:
    summ.append([label,val]); summ.cell(summ.max_row,2).number_format=fmt
summ.append(["Forecast accuracy on unseen weeks",S["accuracy"]]); summ.cell(summ.max_row,2).number_format="0.0%"
summ.append(["Data period",f'{S["from"]} to {S["to"]} (SAMPLE data)'])
for row in summ.iter_rows(min_row=2):
    for c in row: c.font=F()
summ.column_dimensions["B"].width=40

fc=wb.create_sheet("Forecast 13 weeks")
sheet(fc,["SKU","Product","Method chosen"]+[f"Week +{k}" for k in range(1,14)],[9,22,36]+[9]*13)
for i in I: fc.append([i["sku"],i["name"],i["method"]]+[round(v) for v in i["forecast"]])
finish(fc,freeze="D2")
sp=wb.create_sheet("Suppliers")
sheet(sp,["Supplier","Purchase orders","On-time %","Fill rate %","Rejected %","Avg lead (days)","Score (0-100)","Rating"],[22,14,11,11,11,14,13,12])
for s in sorted(R["suppliers"],key=lambda s:-s.get("score",0)):
    sp.append([s["name"],s["orders"],s.get("onTime"),s.get("fill"),s.get("reject"),s.get("leadDays"),s.get("score"),s.get("rating")])
finish(sp,{"C":"0%","D":"0%","E":"0.0%","F":"0.0","G":"0"})
wb.save(ROOT/"reports/MSME_Inventory_Planner.xlsx")

# ---------------- PDF ----------------
st=getSampleStyleSheet(); NAVY=colors.HexColor("#1F3A5F")
for k in ("Title","Heading2"): st[k].textColor=NAVY
def P(t,s="BodyText"): return Paragraph(t,st[s])
def table(rows,widths):
    t=Table(rows,colWidths=widths,repeatRows=1)
    t.setStyle(TableStyle([("BACKGROUND",(0,0),(-1,0),NAVY),("TEXTCOLOR",(0,0),(-1,0),colors.white),("FONT",(0,0),(-1,0),"Helvetica-Bold",8),
      ("FONT",(0,1),(-1,-1),"Helvetica",8),("ROWBACKGROUNDS",(0,1),(-1,-1),[colors.white,colors.HexColor("#F1F4F8")]),("VALIGN",(0,0),(-1,-1),"MIDDLE")]))
    return t
rs=lambda v:f"Rs {v/1e5:,.2f} lakh"
risk=[i for i in I if i["status"] in("Stockout risk","Reorder now")]
excess=sorted([i for i in I if i["status"]=="Excess"],key=lambda i:-i["excessValue"])
story=[P("Inventory &amp; Supply Chain: Management Report","Title"),
 P(f"<b>SAMPLE DATA</b> (synthetic, for demonstration). Sales weeks {S['from']} to {S['to']}; {S['skus']} products."),
 P("Decisions this week","Heading2")]
top=sorted(risk,key=lambda i:i["priority"])[:3]
bul=[f"<b>Place {S['orderCount']} purchase orders worth {rs(S['orderValue'])}.</b> Start with {', '.join(i['name'] for i in top)}.",
 f"<b>{S['stockout']} products will run short before a new order can arrive</b>; about {rs(S['salesAtRisk'])} of sales is exposed.",
 f"<b>Stop reordering {len(excess)} overstocked products</b> and run offers on them: {rs(S['excessValue'])} is tied up, mostly in {', '.join(i['name'] for i in excess[:3])}."]
weak=[s for s in R["suppliers"] if s.get("rating")!="Preferred"]
if weak: bul.append("<b>Follow up with "+" and ".join(s["name"] for s in weak)+"</b>: on-time delivery of "+" and ".join(f"{s['onTime']:.0%}" for s in weak)+".")
story+=[Paragraph(b,st["BodyText"],bulletText="•") for b in bul]
story+=[Spacer(1,8),table([["Stock value","Annual sales","Forecast accuracy","Simple-average accuracy"],
  [rs(S["stockValue"]),rs(S["revenue"]),f"{S['accuracy']:.1%}",f"{S['baseAccuracy']:.1%}"]],[130]*4),
 P("Order now (in priority order)","Heading2"),
 table([["Product","Status","On hand","On order","Reorder point","Order qty","Value (Rs)"]]+
   [[i["name"],i["status"],i["onHand"],i["onOrder"],i["rop"],i["orderQty"],f"{i['orderValue']:,.0f}"] for i in sorted(risk,key=lambda i:i["priority"])],[140,80,52,52,70,55,70]),
 PageBreak(),P("Weekly sales value: actual and 13-week forecast (Rs lakh)","Heading2")]
w,f=R["weeklyRevenue"],R["forecastRevenue"]
d=Drawing(520,190); lp=LinePlot(); lp.x,lp.y,lp.width,lp.height=35,30,470,140
lp.data=[[(k,v/1e5) for k,v in enumerate(w)],[(len(w)-1,w[-1]/1e5)]+[(len(w)+k,v/1e5) for k,v in enumerate(f)]]
lp.lines[0].strokeColor=colors.HexColor("#2a78d6"); lp.lines[1].strokeColor=colors.HexColor("#d9661f"); lp.lines[1].strokeDashArray=[4,2]
lp.yValueAxis.valueMin=0; lp.xValueAxis.valueMin=0; lp.xValueAxis.valueMax=len(w)+len(f)
lp.xValueAxis.valueStep=13; lp.xValueAxis.labelTextFormat=lambda x:f"wk {int(x)+1}"
d.add(lp); d.add(String(40,6,"Blue: actual    Orange dashed: forecast",fontSize=8))
story+=[d,P("Overstock","Heading2"),
 table([["Product","On hand","Weeks of cover","Excess units","Excess value (Rs)"]]+[[i["name"],i["onHand"],f"{i['cover']:.1f}" if i["cover"] else "-",i["excessUnits"],f"{i['excessValue']:,.0f}"] for i in excess],[170,70,90,80,100]),
 P("Supplier scorecard","Heading2"),
 table([["Supplier","On time","Fill rate","Rejected","Lead days","Score","Rating"]]+[[s["name"],f"{s['onTime']:.0%}",f"{s['fill']:.0%}",f"{s['reject']:.1%}",f"{s['leadDays']:.1f}",f"{s['score']:.0f}",s["rating"]] for s in sorted(R["suppliers"],key=lambda s:-s.get("score",0)) if s["orders"]],[150,60,60,60,60,50,70]),
 P("How the numbers are worked out","Heading2"),
 P("Forecast: four methods are compared per product; the one with the lowest error on an earlier 13-week window is used. Accuracy is 1 minus weighted absolute error on the following 13 weeks, which were not used to choose. Safety stock covers both demand and supplier lead-time variation. Service levels: A 97.5%, B 95%, C 90%. Ordering cost (Rs 500) and holding rate (24% a year) are assumptions; replace them with your own.")]
SimpleDocTemplate(str(ROOT/"reports/MSME_Management_Report.pdf"),pagesize=A4,leftMargin=36,rightMargin=36,topMargin=36,bottomMargin=36).build(story)
