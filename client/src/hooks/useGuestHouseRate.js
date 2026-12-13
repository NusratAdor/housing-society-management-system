// client/src/hooks/useGuestHouseRate.js
//
// Guest house rate (৳ per night) set by an admin. Public: no login needed.
// rate is null while loading or if the request fails, so the page never
// shows a guessed price.

import { useEffect, useState } from "react";
import { useAppContext } from "../context/AppContext";

const useGuestHouseRate = () => {
  const { axios } = useAppContext();
  const [rate, setRate] = useState(null);

  useEffect(() => {
    let alive = true;
    axios
      .get("/api/service-requests/rates")
      .then(({ data }) => {
        if (alive && data?.success && Number.isFinite(data.guestHouse?.amount)) {
          setRate(data.guestHouse.amount);
        }
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [axios]);

  return rate;
};

export default useGuestHouseRate;
