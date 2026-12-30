using Toybox.Application as App;
using Toybox.Graphics as Gfx;
using Toybox.Math;
using Toybox.System as Sys;
using Toybox.Time;
using Toybox.WatchUi as Ui;

// KOM Pacer - zeigt die Leistung, die JETZT noetig ist, um das Segment in KOM-Zeit zu fahren.
//
// Segment-Array (aus resources/jsonData/segments.json, erzeugt von tools/build_segments.py):
//  0 Name, 1 KOM-Zeit s, 2/3 Start lat/lon (Mikrograd), 4/5 Ende lat/lon,
//  6 Abschnittslaengen m, 7 sin(Steigung)*1000, 8 Kurs Grad, 9 Pacing-Faktor %
class KomPacerField extends Ui.DataField {

    // Fahrer / Konfiguration
    var mM, mCda, mCrr, mEta, mWf, mMg;
    var mSegs;
    var mSeg = null;
    var mSi = -1;
    var mTotal = 0.0;

    // Wetter
    var mWs = 0.0;      // Wind m/s in 10 m Hoehe
    var mWd = 0.0;      // Windrichtung (woher), Grad
    var mTc = 15.0;     // Temperatur C
    var mPr = 1013.0;   // Druck hPa
    var mWxT = 0;       // Unix-Zeit der Wetterdaten (0 = keine)
    var mWindOk = false;
    var mAp = null;     // Umgebungsdruck vom Geraet (Pa)

    // Loeser
    var mV = null;      // Geschwindigkeit je Abschnitt (Warmstart)
    var mV0 = null;     // Plan-Geschwindigkeiten beim Segmentstart
    var mHw = null;     // Gegenwind je Abschnitt
    var mK = 0.22;      // 0.5 * rho * CdA
    var mP = 250.0;     // Basisleistung
    var mIter = 0;

    // Zustand: 0 = Anfahrt, 1 = im Segment, 2 = Ziel
    var mState = 0;
    var mPrevAlong = null;
    var mToStart = -1.0;
    var mGps = false;
    var mT0 = 0;
    var mEndT = 0;
    var mDist = 0.0;
    var mIdx = 0;
    var mSecStart = 0.0;
    var mPlanT = 0.0;
    var mDelta = 0.0;
    var mResult = 0.0;
    var mTarget = 0.0;

    // Messwerte
    var mPa = 0;
    var mPb = 0;
    var mP3 = 0.0;
    var mLastT = null;
    var mLastEd = null;
    var mTick = 0;
    var mDx = 0.0;
    var mDy = 0.0;

    function initialize() {
        DataField.initialize();
        var c = Ui.loadResource(Rez.JsonData.cfg);
        mM = c["m"].toFloat();
        mCda = c["cda"].toFloat();
        mCrr = c["crr"].toFloat();
        mEta = c["eta"].toFloat();
        mWf = c["wf"].toFloat();
        mMg = c["mg"].toFloat();
        mTc = c["tc"].toFloat();
        mPr = c["pr"].toFloat();
        mSegs = c["segs"];
        var wx = App.Storage.getValue("wx");
        if (wx != null) {
            readWeather(wx);
        }
        if (mSegs.size() > 0) {
            selectSeg(0);
        }
    }

    // ---------- Wetter / Umgebung ----------

    function readWeather(d) {
        if (d == null || d.size() < 5 || d[0] == null || d[1] == null) {
            return;
        }
        mWs = d[0].toFloat();
        mWd = d[1].toFloat();
        if (d[2] != null) { mTc = d[2].toFloat(); }
        if (d[3] != null) { mPr = d[3].toFloat(); }
        mWxT = d[4];
    }

    function setWeather(d) {
        readWeather(d);
        updateEnv();
    }

    function updateEnv() {
        var pr = mPr;
        if (mAp != null && mAp > 80000) {
            pr = mAp / 100.0;
        }
        var rho = pr * 100.0 / (287.05 * (mTc + 273.15));
        mK = 0.5 * rho * mCda;
        // Winddaten aelter als 90 min werden ignoriert
        mWindOk = (mWxT != 0) && (Time.now().value() - mWxT < 5400);
        if (mSeg != null) {
            var b = mSeg[8];
            var w = mWindOk ? mWs * mWf : 0.0;
            for (var i = 0; i < b.size(); i++) {
                mHw[i] = w * Math.cos((mWd - b[i]) * 0.0174533);
            }
        }
    }

    // ---------- Segmentwahl ----------

    function selectSeg(i) {
        mSi = i;
        mSeg = mSegs[i];
        var l = mSeg[6];
        var n = l.size();
        mV = new [n];
        mHw = new [n];
        mTotal = 0.0;
        for (var j = 0; j < n; j++) {
            mV[j] = 8.0;
            mHw[j] = 0.0;
            mTotal += l[j];
        }
        mP = 250.0;
        mIter = 0;
        mPrevAlong = null;
        updateEnv();
        // Position fuer die Wetterabfrage im Hintergrund
        App.Storage.setValue("ll", [mSeg[2] / 1000000.0, mSeg[3] / 1000000.0]);
    }

    // Position relativ zu einem Punkt (Mikrograd) in Metern -> mDx (Ost), mDy (Nord)
    function relTo(la, lo, laU, loU) {
        var k = 0.000000017453292519943295d;
        var r0 = laU * k;
        mDy = ((la - r0) * 6371000.0d).toFloat();
        mDx = ((lo - loU * k) * 6371000.0d).toFloat() * Math.cos(r0).toFloat();
    }

    // ---------- Physik ----------

    // Zeit fuer den Rest des Segments bei Basisleistung p (stationaer je Abschnitt)
    function timeFor(p, i0, rem0, store) {
        var l = mSeg[6];
        var s = mSeg[7];
        var f = mSeg[9];
        var n = l.size();
        var t = 0.0;
        var mg = mM * 9.81;
        for (var i = i0; i < n; i++) {
            var a = mg * (s[i] * 0.001 + mCrr);
            var pw = p * f[i] * 0.01 * mEta;
            var h = mHw[i];
            var v = mV[i];
            for (var j = 0; j < 2; j++) {
                var va = v + h;
                var ab = (va < 0) ? -va : va;
                var fv = (a + mK * va * ab) * v - pw;
                var d = a + mK * ab * (va + 2.0 * v);
                if (d < 1.0) { d = 1.0; }
                v -= fv / d;
                if (v < 1.0) { v = 1.0; } else if (v > 25.0) { v = 25.0; }
            }
            if (store) { mV[i] = v; }
            t += ((i == i0) ? rem0 : l[i]) / v;
        }
        return t;
    }

    // Ein Newton-Schritt auf die Basisleistung, so dass Restzeit = tTarget
    function solveStep(i0, rem0, tTarget) {
        if (tTarget < 3.0) {
            // letzte Sekunden: Leistung halten (keine Spruenge kurz vor dem Ziel)
            return;
        }
        var t1 = timeFor(mP, i0, rem0, true);
        var t2 = timeFor(mP + 5.0, i0, rem0, false);
        var dt = (t2 - t1) / 5.0;
        if (dt > -0.0005) { dt = -0.0005; }
        var np = mP + (tTarget - t1) / dt;
        if (np > mP * 1.3) { np = mP * 1.3; } else if (np < mP * 0.7) { np = mP * 0.7; }
        if (np < 30.0) { np = 30.0; } else if (np > 1500.0) { np = 1500.0; }
        mP = np;
        mIter++;
    }

    // ---------- Hauptschleife (1x pro Sekunde) ----------

    function compute(info) {
        var now = Sys.getTimer();
        var dt = 1.0;
        if (mLastT != null) {
            dt = (now - mLastT) / 1000.0;
            if (dt <= 0 || dt > 5.0) { dt = 1.0; }
        }
        mLastT = now;

        var pw = info.currentPower;
        if (pw == null) { pw = 0; }
        mP3 = (mPa + mPb + pw) / 3.0;
        mPa = mPb;
        mPb = pw;

        var spd = info.currentSpeed;
        if (spd == null) { spd = 0.0; }

        var ed = info.elapsedDistance;
        var dd = spd * dt;
        if (ed != null && mLastEd != null && ed > mLastEd && ed - mLastEd < 60) {
            dd = ed - mLastEd;
        }
        mLastEd = ed;

        if (mSeg == null) {
            return;
        }

        mTick++;
        if (mTick % 30 == 1) {
            if (info has :ambientPressure) {
                mAp = info.ambientPressure;
            }
            updateEnv();
        }

        var loc = info.currentLocation;
        mGps = (loc != null);
        var la = 0.0d;
        var lo = 0.0d;
        if (mGps) {
            var r = loc.toRadians();
            la = r[0];
            lo = r[1];
        }

        if (mState == 2 && now - mEndT > 20000) {
            mState = 0;
            selectSeg(mSi);
        }

        if (mState == 0) {
            if (mGps) {
                // naechstgelegenes Segment waehlen
                var best = 0;
                var bd = 1.0e9;
                for (var i = 0; i < mSegs.size(); i++) {
                    relTo(la, lo, mSegs[i][2], mSegs[i][3]);
                    var d = Math.sqrt(mDx * mDx + mDy * mDy);
                    if (d < bd) { bd = d; best = i; }
                }
                if (best != mSi) {
                    selectSeg(best);
                }
                mToStart = bd;
                // Startlinie ueberfahren?
                relTo(la, lo, mSeg[2], mSeg[3]);
                var b = mSeg[8][0] * 0.0174533;
                var along = mDx * Math.sin(b) + mDy * Math.cos(b);
                var cross = mDx * Math.cos(b) - mDy * Math.sin(b);
                if (cross < 0) { cross = -cross; }
                if (mPrevAlong != null && mPrevAlong < 0 && along >= 0 && along < 60 && cross < 30 && spd > 1.5) {
                    // Start: Zeit/Strecke auf den Moment des Ueberfahrens zurueckrechnen
                    mState = 1;
                    mT0 = now - (along / spd * 1000).toNumber();
                    mDist = along;
                    mIdx = 0;
                    mSecStart = 0.0;
                    mPlanT = 0.0;
                    mDelta = 0.0;
                    mV0 = new [mV.size()];
                    for (var i = 0; i < mV.size(); i++) { mV0[i] = mV[i]; }
                } else {
                    mPrevAlong = (bd < 200) ? along : null;
                }
            }
            if (mState == 0) {
                solveStep(0, mSeg[6][0], mSeg[1] - mMg);
                mTarget = mP * mSeg[9][0] * 0.01;
            }
        } else if (mState == 1) {
            var l = mSeg[6];
            var n = l.size();
            mDist += dd;
            while (mIdx < n - 1 && mDist >= mSecStart + l[mIdx]) {
                mPlanT += l[mIdx] / mV0[mIdx];
                mSecStart += l[mIdx];
                mIdx++;
            }
            var el = (now - mT0) / 1000.0;
            var rem = mSecStart + l[mIdx] - mDist;
            if (rem < 1.0) { rem = 1.0; }
            solveStep(mIdx, rem, mSeg[1] - mMg - el);
            mTarget = mP * mSeg[9][mIdx] * 0.01;
            var into = mDist - mSecStart;
            if (into > l[mIdx]) { into = l[mIdx]; }
            mDelta = el - (mPlanT + into / mV0[mIdx]);

            // Ziel: Ziellinie ueberfahren (oder Strecke deutlich ueberschritten)
            var fin = false;
            var tEnd = el;
            if (mGps && mDist > mTotal - 60) {
                relTo(la, lo, mSeg[4], mSeg[5]);
                var b = mSeg[8][n - 1] * 0.0174533;
                var along = mDx * Math.sin(b) + mDy * Math.cos(b);
                var cross = mDx * Math.cos(b) - mDy * Math.sin(b);
                if (cross < 0) { cross = -cross; }
                if (along >= 0 && cross < 30) {
                    fin = true;
                    if (spd > 1.0) { tEnd = el - along / spd; }
                }
            }
            if (!fin && mDist > mTotal + 40) {
                fin = true;
                if (spd > 1.0) { tEnd = el - (mDist - mTotal) / spd; }
            }
            if (fin) {
                mResult = tEnd;
                mState = 2;
                mEndT = now;
            } else if (el > 2 * mSeg[1] + 60) {
                // abgebrochen
                mState = 0;
                selectSeg(mSi);
            }
        }
    }

    // ---------- Anzeige ----------

    function fmtTime(s) {
        var t = (s + 0.5).toNumber();
        return (t / 60).format("%d") + ":" + (t % 60).format("%02d");
    }

    function onUpdate(dc) {
        var bg = getBackgroundColor();
        var fg = (bg == Gfx.COLOR_BLACK) ? Gfx.COLOR_WHITE : Gfx.COLOR_BLACK;
        dc.setColor(fg, bg);
        dc.clear();
        var w = dc.getWidth();
        var h = dc.getHeight();
        var cx = w / 2;
        var big = (h >= 240);
        var mid = (h >= 110);
        var ctr = Gfx.TEXT_JUSTIFY_CENTER;
        var y = 0;

        if (mSeg == null) {
            dc.drawText(cx, h / 2 - 10, Gfx.FONT_SMALL, "Kein Segment", ctr);
            return;
        }

        var ratio = (mTarget > 1.0) ? mP3 / mTarget : 0.0;
        var zc = Gfx.COLOR_BLUE;
        if (ratio < 0.88) { zc = Gfx.COLOR_RED; }
        else if (ratio < 0.96) { zc = Gfx.COLOR_ORANGE; }
        else if (ratio <= 1.04) { zc = Gfx.COLOR_DK_GREEN; }

        // Titel
        if (mid) {
            var ft = big ? Gfx.FONT_SMALL : Gfx.FONT_XTINY;
            var title = mSeg[0];
            if (mState == 2) {
                title = "ZIEL " + fmtTime(mResult) + ((mResult < mSeg[1]) ? " KOM!" : "");
            }
            dc.drawText(cx, y, ft, title, ctr);
            y += dc.getFontHeight(ft);
        }

        // Soll-Leistung
        var fn = big ? Gfx.FONT_NUMBER_HOT : (mid ? Gfx.FONT_NUMBER_MEDIUM : Gfx.FONT_NUMBER_MILD);
        var tg = "---";
        if (mState != 0 || mIter >= 4) {
            tg = mTarget.format("%d");
        }
        dc.drawText(cx, y, fn, tg, ctr);
        if (mid) {
            dc.drawText(4, y + 2, Gfx.FONT_XTINY, "SOLL", Gfx.TEXT_JUSTIFY_LEFT);
            dc.drawText(w - 4, y + 2, Gfx.FONT_XTINY, "W", Gfx.TEXT_JUSTIFY_RIGHT);
        }
        y += dc.getFontHeight(fn) + 2;

        // Balken: rot | gelb | GRUEN (Mitte) | blau     (80 % .. 120 % der Soll-Leistung)
        var gh = big ? 34 : (mid ? 20 : 12);
        if (!mid) {
            gh = h - y - 6;
            if (gh < 6) { gh = 6; }
        }
        var gx = 6;
        var gw = w - 12;
        var u = gw / 5;
        dc.setColor(Gfx.COLOR_RED, bg);
        dc.fillRectangle(gx, y, u, gh);
        dc.setColor(Gfx.COLOR_YELLOW, bg);
        dc.fillRectangle(gx + u, y, u, gh);
        dc.setColor(Gfx.COLOR_GREEN, bg);
        dc.fillRectangle(gx + 2 * u, y, u, gh);
        dc.setColor(Gfx.COLOR_BLUE, bg);
        dc.fillRectangle(gx + 3 * u, y, gw - 3 * u, gh);
        // Zeiger = aktuelle Leistung (3 s)
        var pos = (ratio - 0.8) / 0.4;
        if (pos < 0.0) { pos = 0.0; } else if (pos > 1.0) { pos = 1.0; }
        var nx = gx + (pos * gw).toNumber();
        dc.setColor(bg, bg);
        dc.fillRectangle(nx - 5, y - 4, 10, gh + 8);
        dc.setColor(fg, bg);
        dc.fillRectangle(nx - 3, y - 4, 6, gh + 8);
        y += gh + 6;

        if (!mid) {
            return;
        }

        // Ist-Leistung
        if (big) {
            dc.setColor(zc, Gfx.COLOR_TRANSPARENT);
            dc.drawText(cx, y, Gfx.FONT_NUMBER_MEDIUM, mP3.format("%d"), ctr);
            dc.setColor(fg, Gfx.COLOR_TRANSPARENT);
            dc.drawText(4, y + 2, Gfx.FONT_XTINY, "IST", Gfx.TEXT_JUSTIFY_LEFT);
            dc.drawText(w - 4, y + 2, Gfx.FONT_XTINY, "W", Gfx.TEXT_JUSTIFY_RIGHT);
            y += dc.getFontHeight(Gfx.FONT_NUMBER_MEDIUM);
        }

        // Statuszeile
        var line;
        var fl = big ? Gfx.FONT_MEDIUM : Gfx.FONT_SMALL;
        if (mState == 1) {
            var rest = mTotal - mDist;
            if (rest < 0) { rest = 0.0; }
            line = ((mDelta >= 0) ? "+" : "") + mDelta.format("%.0f") + " s   "
                + ((rest >= 1000) ? (rest / 1000.0).format("%.2f") + " km" : rest.format("%d") + " m");
            if (!big) { line = mP3.format("%d") + " W  " + line; }
            dc.setColor((mDelta > 0.5) ? Gfx.COLOR_RED : Gfx.COLOR_DK_GREEN, Gfx.COLOR_TRANSPARENT);
        } else if (mState == 2) {
            var df = mResult - mSeg[1];
            line = "KOM " + fmtTime(mSeg[1]) + "  " + ((df >= 0) ? "+" : "") + df.format("%.0f") + " s";
            dc.setColor((df >= 0) ? Gfx.COLOR_RED : Gfx.COLOR_DK_GREEN, Gfx.COLOR_TRANSPARENT);
        } else if (!mGps) {
            line = "Kein GPS";
        } else if (mToStart >= 1000) {
            line = "Start in " + (mToStart / 1000.0).format("%.1f") + " km";
        } else {
            line = "Start in " + mToStart.format("%d") + " m";
        }
        dc.drawText(cx, y, fl, line, ctr);
        dc.setColor(fg, Gfx.COLOR_TRANSPARENT);
        y += dc.getFontHeight(fl);

        // Wind / Temperatur
        if (big || y + dc.getFontHeight(Gfx.FONT_XTINY) <= h) {
            var wl;
            if (mWindOk) {
                var dirs = ["N", "NO", "O", "SO", "S", "SW", "W", "NW"];
                wl = "Wind " + mWs.format("%.1f") + " " + dirs[((mWd + 22.5) / 45).toNumber() % 8];
                var hw = mHw[(mState == 1) ? mIdx : 0];
                wl += (hw >= 0) ? "  Gegen " : "  Rueck ";
                wl += ((hw >= 0) ? hw : -hw).format("%.1f") + "  " + mTc.format("%d") + "C";
            } else {
                wl = "Wind: keine Daten  " + mTc.format("%d") + "C";
            }
            dc.drawText(cx, y, big ? Gfx.FONT_SMALL : Gfx.FONT_XTINY, wl, ctr);
        }
    }
}
