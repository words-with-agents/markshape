import markshape from "markshape/doctor";
import { defineDoctorConfig } from "vite-doctor/config";

export default defineDoctorConfig({ extensions: [markshape()] });
