import { Router, type IRouter } from "express";
import adminRouter from "./admin";
import authRouter from "./auth";
import bookingsRouter from "./bookings";
import clientsRouter from "./clients";
import faqsRouter from "./faqs";
import galleryRouter from "./gallery";
import healthRouter from "./health";
import inquiriesRouter from "./inquiries";
import instagramRouter from "./instagram";
import reportsRouter from "./reports";
import reviewsRouter from "./reviews";
import servicesRouter from "./services";
import storageRouter from "./storage";
import studioRouter from "./studio";

const router: IRouter = Router();

router.use(healthRouter);
router.use(authRouter);
router.use(studioRouter);
router.use(servicesRouter);
router.use(galleryRouter);
router.use(reviewsRouter);
router.use(bookingsRouter);
router.use(clientsRouter);
router.use(reportsRouter);
router.use(faqsRouter);
router.use(inquiriesRouter);
router.use(instagramRouter);
router.use(adminRouter);
router.use(storageRouter);

export default router;
