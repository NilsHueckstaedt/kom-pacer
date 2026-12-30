using Toybox.Application as App;
using Toybox.Background as Bg;
using Toybox.Communications as Comm;
using Toybox.System as Sys;
using Toybox.Time;

// Wetterdaten: [Wind m/s (10 m Hoehe), Windrichtung Grad (woher), Temp C, Druck hPa, Unix-Zeit]

(:background)
class KomPacerApp extends App.AppBase {

    var mField = null;

    function initialize() {
        AppBase.initialize();
    }

    function getInitialView() {
        mField = new KomPacerField();
        // alle 5 min Wind + Temperatur ueber das gekoppelte Handy holen
        Bg.registerForTemporalEvent(new Time.Duration(300));
        return [mField];
    }

    function getServiceDelegate() {
        return [new KomPacerBg()];
    }

    function onBackgroundData(data) {
        if (data != null) {
            App.Storage.setValue("wx", data);
            if (mField != null) {
                mField.setWeather(data);
            }
        }
    }
}

(:background)
class KomPacerBg extends Sys.ServiceDelegate {

    function initialize() {
        ServiceDelegate.initialize();
    }

    function onTemporalEvent() {
        var ll = App.Storage.getValue("ll");
        if (ll == null) {
            Bg.exit(null);
            return;
        }
        Comm.makeWebRequest(
            "https://api.open-meteo.com/v1/forecast",
            {
                "latitude" => ll[0],
                "longitude" => ll[1],
                "current" => "temperature_2m,surface_pressure,wind_speed_10m,wind_direction_10m",
                "wind_speed_unit" => "ms"
            },
            {
                :method => Comm.HTTP_REQUEST_METHOD_GET,
                :responseType => Comm.HTTP_RESPONSE_CONTENT_TYPE_JSON
            },
            method(:onWeather)
        );
    }

    function onWeather(code, data) {
        var out = null;
        if (code == 200 && data != null) {
            var c = data["current"];
            if (c != null && c["wind_speed_10m"] != null) {
                out = [
                    c["wind_speed_10m"],
                    c["wind_direction_10m"],
                    c["temperature_2m"],
                    c["surface_pressure"],
                    Time.now().value()
                ];
            }
        }
        Bg.exit(out);
    }
}
