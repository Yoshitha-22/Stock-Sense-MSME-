"""Creates SAMPLE (synthetic) data for an imaginary FMCG distributor. Replace with real data."""
import csv, math, random, datetime as dt, pathlib
R = random.Random(7)
D = pathlib.Path(__file__).resolve().parent.parent / "data"
START, WEEKS = dt.date(2024, 12, 16), 104
SUP = [("S01","Shree Traders",.95,7),("S02","Bharat Wholesale",.85,10),("S03","Kaveri Foods",.90,12),
       ("S04","Metro Packaging",.65,18),("S05","Sunrise Agencies",.80,9),("S06","Northline Supplies",.72,15)]
CAT = {"Staples":(["Atta 5kg","Basmati Rice 5kg","Toor Dal 1kg","Sugar 1kg","Salt 1kg","Sunflower Oil 1L","Mustard Oil 1L","Poha 500g"],180,None),
 "Beverages":(["Tea 500g","Coffee 200g","Mango Drink 1L","Lemon Squash 750ml","Soda 750ml","Glucose Powder 500g","Buttermilk 200ml","Coconut Water 200ml"],110,19),
 "Snacks":(["Glucose Biscuits","Cream Biscuits","Namkeen 400g","Potato Chips","Instant Noodles","Chocolate Bar","Soan Papdi 500g","Dry Fruit Box"],75,44),
 "Personal Care":(["Bath Soap","Shampoo 180ml","Toothpaste 200g","Hair Oil 200ml","Face Wash","Talc 300g","Body Lotion","Shaving Cream"],130,None),
 "Home Care":(["Detergent 1kg","Dishwash Bar","Floor Cleaner 1L","Toilet Cleaner","Mosquito Coil","Agarbatti Pack","Matchbox Bundle","LED Bulb 9W"],95,None)}
def w(name, head, rows):
    with open(D/name,"w",newline="") as f:
        c=csv.writer(f); c.writerow(head); c.writerows(rows)
products, sales, pos = [], [], []
n=0
for cat,(items,price0,peak) in CAT.items():
    for item in items:
        n+=1; sku=f"SKU{n:03d}"
        base=math.exp(R.uniform(math.log(12),math.log(220)))
        price=round(price0*R.uniform(.45,1.9)); cost=round(price*R.uniform(.72,.88),2)
        sup=SUP[R.randrange(len(SUP))]
        trend=R.uniform(-.0015,.004); noise=R.choice([.08,.12,.18,.25,.45])
        amp=R.uniform(.35,.9) if peak else R.uniform(0,.08)
        if item in("Soan Papdi 500g","Dry Fruit Box","Agarbatti Pack"): peak_,amp=44,1.4
        elif item=="Body Lotion": peak_,amp=2,.9
        else: peak_=peak
        series=[]
        for t in range(WEEKS):
            d=START+dt.timedelta(weeks=t); wk=d.isocalendar()[1]
            s=1.0
            if peak_:
                dist=min(abs(wk-peak_),52-abs(wk-peak_)); s+=amp*math.exp(-(dist/5)**2)
            q=max(0,round(base*(1+trend*t)*s*R.lognormvariate(0,noise)))
            series.append(q); sales.append((d.isoformat(),sku,q))
        recent=sum(series[-8:])/8; lt=sup[3]
        cover=R.choice([.4,.8,1.2,2,3,4,6,9,14])
        onhand=round(recent*cover*R.uniform(.8,1.2)); onorder=round(recent*R.choice([0,0,0,1,2]))
        moq=R.choice([12,24,48,100])
        products.append((sku,item,cat,sup[0],cost,price,onhand,onorder,moq,lt))
        for k in range(8):
            od=START+dt.timedelta(days=60+k*78+R.randrange(30))
            late=0 if R.random()<sup[2] else R.randint(1,9)
            early=-R.randint(0,1) if late==0 else 0
            q=max(moq,round(base*3))
            rec=q if R.random()<sup[2]+.05 else round(q*R.uniform(.75,.97))
            rej=round(rec*R.uniform(0,.06 if sup[2]<.75 else .02))
            pos.append((f"PO{len(pos)+1:04d}",sup[0],sku,od.isoformat(),(od+dt.timedelta(lt)).isoformat(),
                        (od+dt.timedelta(lt+late+early)).isoformat(),q,rec,rej))
w("products.csv",["sku","name","category","supplier_id","unit_cost","unit_price","on_hand","on_order","moq","lead_time_days"],products)
w("sales.csv",["week_start","sku","units"],sales)
w("suppliers.csv",["supplier_id","name"],[(s[0],s[1]) for s in SUP])
w("purchase_orders.csv",["po_id","supplier_id","sku","order_date","promised_date","received_date","qty_ordered","qty_received","qty_rejected"],pos)
